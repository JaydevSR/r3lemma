// Deliberately small, local files with known extraction order and page labels.
export function paper({ encrypted = false, count = 3, excess = false } = {}) {
  const streams = [
    'BT /F1 14 Tf 20 240 Td (LEFT observation) Tj 0 -22 Td (Repeat number.) Tj 0 -24 Td (Repeat number.) Tj 220 46 Td (RIGHT unrelated marker) Tj ET',
    'BT /F1 14 Tf 25 245 Td (Rotated Observation) Tj ET',
    'q 90 0 0 90 50 50 cm BI /W 2 /H 2 /BPC 8 /CS /G /F /AHx ID 0000FFFF> EI Q',
  ]
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R /PageLabels << /Nums [0 << /S /r /St 4 >> 1 << /S /D /St 13 >>] >> >>',
    '<< /Type /Pages /Count ' +
      count +
      ' /Kids [' +
      Array.from({ length: count }, (_, i) => 7 + 2 * i + ' 0 R').join(' ') +
      '] >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Annot /Subtype /Link /Rect [20 200 60 244] /A << /S /URI /URI (https://example.invalid/) >> >>',
    '<< /Type /ExtGState >>',
    encrypted
      ? '<< /Filter /Standard /V 1 /R 2 /Length 40 /P -4 /O <' +
        '00'.repeat(32) +
        '> /U <' +
        '00'.repeat(32) +
        '> >>'
      : 'null',
  ]
  for (let i = 0; i < count; i++) {
    const stream =
      excess && !i
        ? 'BT /F1 14 Tf 10 220 Td ' +
          '(Bad extraction text range missing in scan. ) Tj 0 -0.07 Td '.repeat(2600) +
          'ET'
        : streams[i % 3]
    objects.push(
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 300] /Resources << /Font << /F1 3 0 R >> >> /Contents ' +
        (8 + 2 * i) +
        ' 0 R ' +
        (i === 1 ? '/Rotate 90 ' : '') +
        (i === 0 ? '/Annots [4 0 R] ' : '') +
        '>>',
    )
    objects.push('<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream')
  }
  let data = '%PDF-1.6\n'
  const offsets = objects.map((obj, i) => {
    const at = data.length
    data += i + 1 + ' 0 obj\n' + obj + '\nendobj\n'
    return String(at).padStart(10, '0') + ' 00000 n \n'
  })
  const xref = data.length
  data += 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n' + offsets.join('')
  data +=
    'trailer\n<< /Size ' +
    (objects.length + 1) +
    ' /Root 1 0 R ' +
    (encrypted ? '/Encrypt 6 0 R /ID [<bb><bb>]' : '') +
    ' >>\nstartxref\n' +
    xref +
    '\n%%EOF\n'
  return data
}
