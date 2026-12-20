//! The registry owns the window preference. Nothing goes into project folders.
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{PhysicalPosition, PhysicalSize, WebviewWindow, WindowEvent};

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq)]
struct Placement {
    // Desktop coordinates are physical. Client dimensions are logical so they
    // survive a change of display scale.
    x: i32,
    y: i32,
    width: f64,
    height: f64,
    maximized: bool,
}

#[derive(Clone, Copy)]
struct Screen {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    scale: f64,
}

impl Screen {
    fn contains(&self, x: i32, y: i32) -> bool {
        (0..i64::from(self.width)).contains(&(i64::from(x) - i64::from(self.x)))
            && (0..i64::from(self.height)).contains(&(i64::from(y) - i64::from(self.y)))
    }

    fn fit(self, saved: Option<Placement>, frame: (f64, f64)) -> Placement {
        let scale = self.scale;
        let size = |desired: f64, available: u32, border: f64, min: f64| {
            desired.min(f64::from(available) / scale - border).max(min)
        };
        let width = size(saved.map_or(1180., |p| p.width), self.width, frame.0, 680.);
        let height = size(saved.map_or(780., |p| p.height), self.height, frame.1, 520.);
        let position = |origin: i32, span: u32, extent: f64, requested: Option<i32>| {
            let spare = span.saturating_sub((extent * scale).ceil() as u32) as i32;
            requested
                .unwrap_or_else(|| origin.saturating_add(spare / 2))
                .clamp(origin, origin.saturating_add(spare))
        };
        let same = saved.filter(|p| self.contains(p.x, p.y));
        Placement {
            width,
            height,
            x: position(self.x, self.width, width + frame.0, same.map(|p| p.x)),
            y: position(self.y, self.height, height + frame.1, same.map(|p| p.y)),
            maximized: saved.is_some_and(|p| p.maximized),
        }
    }
}

fn restore(window: &WebviewWindow, saved: Option<Placement>) -> tauri::Result<Option<Placement>> {
    let screen = |m: &tauri::Monitor| {
        let area = m.work_area();
        Screen {
            x: area.position.x,
            y: area.position.y,
            width: area.size.width,
            height: area.size.height,
            scale: m.scale_factor(),
        }
    };
    let saved = saved.filter(|p| {
        p.width >= 680. && p.height >= 520. && p.width.is_finite() && p.height.is_finite()
    });
    let monitors = window.available_monitors()?;
    let monitor = saved
        .and_then(|p| monitors.iter().map(screen).find(|m| m.contains(p.x, p.y)))
        .or_else(|| window.primary_monitor().ok().flatten().as_ref().map(screen))
        .or_else(|| monitors.first().map(screen));
    let Some(m) = monitor else { return Ok(None) };
    let scale = window.scale_factor()?;
    let outer = window.outer_size()?;
    let inner = window.inner_size()?;
    let frame = (
        f64::from(outer.width.saturating_sub(inner.width)) / scale,
        f64::from(outer.height.saturating_sub(inner.height)) / scale,
    );
    let bounds = m.fit(saved, frame);
    window.set_position(PhysicalPosition::new(bounds.x, bounds.y))?;
    window.set_size(PhysicalSize::new(
        (bounds.width * m.scale).round() as u32,
        (bounds.height * m.scale).round() as u32,
    ))?;
    if bounds.maximized {
        window.maximize()?;
    }
    Ok(Some(bounds))
}

fn capture(
    window: &WebviewWindow,
    previous: Option<Placement>,
) -> tauri::Result<Option<Placement>> {
    // On Windows a move can arrive with the new maximized dimensions before
    // the runtime updates its cached window state. Query the actual frame.
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{IsIconic, IsZoomed};
        let hwnd = window.hwnd()?.0;
        // SAFETY: the handle belongs to this live window on its event thread.
        if unsafe { IsIconic(hwnd) } != 0 {
            return Ok(previous);
        }
        if unsafe { IsZoomed(hwnd) } != 0 {
            return Ok(previous.map(|p| Placement {
                maximized: true,
                ..p
            }));
        }
    }
    if window.is_minimized()? || window.is_fullscreen()? {
        return Ok(previous);
    }
    if window.is_maximized()? {
        return Ok(previous.map(|p| Placement {
            maximized: true,
            ..p
        }));
    }
    let position = window.outer_position()?;
    let size = window
        .inner_size()?
        .to_logical::<f64>(window.scale_factor()?);
    if size.width < 679. || size.height < 519. {
        return Ok(previous);
    }
    Ok(Some(Placement {
        x: position.x,
        y: position.y,
        width: size.width.max(680.),
        height: size.height.max(520.),
        maximized: false,
    }))
}

pub fn show(window: &WebviewWindow, path: PathBuf) -> tauri::Result<()> {
    if window.is_visible()? {
        return Ok(());
    }
    let saved = fs::read(&path)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok());
    // An unsupported window manager or a broken preference must not block launch.
    let last = Mutex::new(restore(window, saved).ok().flatten());
    window.show()?;
    let current = window.clone();
    window.on_window_event(move |event| {
        if !matches!(
            event,
            WindowEvent::Moved(_) | WindowEvent::Resized(_) | WindowEvent::CloseRequested { .. }
        ) {
            return;
        }
        let Ok(mut state) = last.lock() else { return };
        if let Ok(value) = capture(&current, *state) {
            *state = value;
        }
        if matches!(event, WindowEvent::CloseRequested { .. }) {
            if let (Some(p), Some(dir)) = (*state, path.parent()) {
                let _ = fs::create_dir_all(dir);
                if let Ok(mut file) = tempfile::NamedTempFile::new_in(dir) {
                    if serde_json::to_writer(&mut file, &p).is_ok() {
                        let _ = file.persist(&path);
                    }
                }
            }
            if current.is_minimized().unwrap_or(false) {
                // Resume a minimized webview so it can present any unsaved-work
                // prompt. Do this after the close callback releases its locks.
                let window = current.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = window.unminimize();
                });
            }
        }
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    const SCREEN: Screen = Screen {
        x: 0,
        y: 30,
        width: 1920,
        height: 1040,
        scale: 1.5,
    };
    #[test]
    fn moves_detached_window_to_work_area_and_keeps_restore_size() {
        let saved = Placement {
            x: -1850,
            y: 50,
            width: 920.,
            height: 605.,
            maximized: true,
        };
        let fit = SCREEN.fit(Some(saved), (16., 60.));
        assert_eq!(
            fit,
            Placement {
                x: 258,
                y: 51,
                ..saved
            }
        );
        assert!(Screen { x: -1920, ..SCREEN }.contains(saved.x, saved.y));
    }
    #[test]
    fn clamps_to_scaled_bounds_and_survives_extreme_coordinates() {
        let mut saved = Placement {
            x: 1910,
            y: 1050,
            width: 2200.,
            height: 2000.,
            maximized: false,
        };
        let p = SCREEN.fit(Some(saved), (16., 60.));
        assert_eq!((p.x, p.y, p.width), (0, 30, 1264.));
        assert!(((p.height + 60.) * 1.5 - 1040.).abs() < 0.01);
        saved.x = i32::MIN;
        saved.y = i32::MAX;
        assert_eq!(SCREEN.fit(Some(saved), (16., 60.)), p);
    }
}
