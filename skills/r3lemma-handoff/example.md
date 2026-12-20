# r3lemma handoff v1

## Question

Can system size alone explain the change in Q?

## Evidence

Simulation table, data rows 1–4

| System size L | Time step h | Observable Q |
| ---: | ---: | ---: |
| 10 | 0.1000 | 1.10000 |
| 20 | 0.0500 | 1.05000 |
| 40 | 0.0250 | 1.02500 |
| 80 | 0.0125 | 1.01250 |

## Tentative conclusions

Each doubling of size coincided with halving the time step. These observations cannot distinguish the two effects.

## Open questions

What happens if we vary size while holding the time step fixed?

## Next step

Compare L = 10 and L = 80 at h = 0.1.
