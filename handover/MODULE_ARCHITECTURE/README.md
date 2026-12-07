# Module Architecture

One file per module/service here — what it's responsible for, how it was built, what
data it ingests, and what routes/endpoints it offers. Where [`../ARCHITECTURE.md`](../ARCHITECTURE.md)
is infra-level (containers, ports, volumes) and [`../DATAFLOW.md`](../DATAFLOW.md) is
chronological (what happens to data as it moves through the app), this folder is
code-level: "where does X live and what does it do."

[`MODULE_FORMAT.md`](MODULE_FORMAT.md) is the standard every module doc should follow
(Overview → How it's built → Pipeline flow → Data ingested → Routes offered →
Config/env → Key files → Limitations/caveats → Known gaps/gotchas, plus a
verification standard). [`HERBASCAN.md`](HERBASCAN.md),
[`IMAGE_QUALITY_CHECK.md`](IMAGE_QUALITY_CHECK.md),
[`COLOUR_CORRECTION.md`](COLOUR_CORRECTION.md), and
[`SPECIES_IDENTIFICATION.md`](SPECIES_IDENTIFICATION.md) are the fullest worked
examples; [`DIGITISATION_PIPELINE.md`](DIGITISATION_PIPELINE.md) was the original,
looser template that `MODULE_FORMAT.md` was distilled from. The
"Limitations/caveats" section is specifically for what a prediction/measurement/
correction module's *approach* can't guarantee (ground truth availability, scoring
calibration, scope boundaries) — distinct from "Known gaps/gotchas," which covers
implementation surprises and stale docs.

## Modules

| Module | File | Status |
| --- | --- | --- |
| The Laravel app itself (platform: auth, Reverb, queues, storage, dependencies) | [`LARAVEL_APP.md`](LARAVEL_APP.md) | Complete |
| Digitisation ingestion (Laravel) + `digitisation_pipeline` OCR/classifier service | [`DIGITISATION_PIPELINE.md`](DIGITISATION_PIPELINE.md) | Complete — original template, lighter depth than `MODULE_FORMAT.md` |
| Image Quality Check (`image_quality_check` service) | [`IMAGE_QUALITY_CHECK.md`](IMAGE_QUALITY_CHECK.md) | Complete |
| Colour Correction (`colour_correction` service) | [`COLOUR_CORRECTION.md`](COLOUR_CORRECTION.md) | Complete, with Limitations/caveats |
| HerbaScan (sheet segmentation + measurement, sibling repo at `../HerBioScan-Segmentation`) | [`HERBASCAN.md`](HERBASCAN.md) | Complete |
| Species identification (`ai_service_identification`, Docker service `ai-identification`) | [`SPECIES_IDENTIFICATION.md`](SPECIES_IDENTIFICATION.md) | Complete, with Limitations/caveats |
| Species distribution modelling (`sdm_pipeline` + Laravel bridge) | [`SDM_PIPELINE.md`](SDM_PIPELINE.md) | Stub — old table format, not yet rewritten to the template |

## Not yet mapped (cross-cutting, not specific to one module above)

- `DetailsController.php` (touches SDM data, role unverified).
- Stats page backend (see `project-stats-page` memory — not re-verified for this doc).
