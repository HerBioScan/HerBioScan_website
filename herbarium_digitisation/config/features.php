<?php

return [
    // The "From species descriptions" block of /species/compare (leaf apex, margin, ... from
    // database/data/ground_truth.json). Off until the source of that file is confirmed; the controller
    // then does not even send the data.
    'species_descriptions' => (bool) env('SPECIES_DESCRIPTIONS_ENABLED', false),
];
