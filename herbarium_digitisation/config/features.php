<?php

return [
    // The "From species descriptions" block of /species/compare (leaf apex, margin, ... from
    // database/data/ground_truth.json). The traits come from the Sarawak gazetteer (confirmed by the
    // person who compiled the file; add the exact reference when known). On by default; set
    // SPECIES_DESCRIPTIONS_ENABLED=false to hide it, and the controller then does not even send the data.
    'species_descriptions' => (bool) env('SPECIES_DESCRIPTIONS_ENABLED', true),
];
