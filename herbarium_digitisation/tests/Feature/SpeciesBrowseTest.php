<?php

use App\Models\ExtractJob;
use App\Models\ExtractJobImage;
use App\Models\HerbariumSheets;
use App\Models\IdentificationRequest;
use App\Models\Institutions;
use App\Models\OcrAnnotation;
use App\Models\PlantMeasurement;
use App\Models\PlantSpecies;
use App\Models\SpeciesAttribute;
use App\Models\User;

beforeEach(function () {
    $this->user = User::factory()->create(['role' => 'senior_botanist']);
    $this->institution = Institutions::create(['institution_name' => 'Test Herbarium']);
});

function makeSpecies(string $name): PlantSpecies
{
    return PlantSpecies::create(['scientific_name' => $name]);
}

function makeSheet(array $attrs = []): HerbariumSheets
{
    return HerbariumSheets::create($attrs + [
        'institution_id' => Institutions::query()->value('institution_id'),
        'collector_name' => 'A. Collector',
    ]);
}

function attachTrait(PlantSpecies $plant, SpeciesAttribute $attribute): void
{
    $plant->traits()->attach($attribute->attribute_id);
}

describe('species tab', function () {
    it('lists species alphabetically with page metadata', function () {
        makeSpecies('Shorea robusta');
        makeSpecies('Dipterocarpus alatus');
        makeSpecies('Hopea odorata');

        $this->actingAs($this->user)->withoutVite()->get('/species')->assertOk()->assertInertia(fn ($page) => $page
            ->component('user/species')
            ->where('species.0.scientific_name', 'Dipterocarpus alatus')
            ->where('species.2.scientific_name', 'Shorea robusta')
            ->where('speciesMeta', ['page' => 1, 'perPage' => 10, 'total' => 3, 'totalPages' => 1])
            ->where('specimens', [])
            ->where('specimensMeta.total', 0));
    });

    it('paginates and clamps per_page to 1..1000', function () {
        foreach (range(1, 12) as $i) {
            makeSpecies(sprintf('Genus species%02d', $i));
        }

        $this->actingAs($this->user)->withoutVite()->get('/species?per_page=5&page=3')->assertInertia(fn ($page) => $page
            ->has('species', 2)
            ->where('speciesMeta', ['page' => 3, 'perPage' => 5, 'total' => 12, 'totalPages' => 3]));

        $this->actingAs($this->user)->withoutVite()->get('/species?per_page=0')->assertInertia(fn ($page) => $page
            ->where('speciesMeta.perPage', 1));
        $this->actingAs($this->user)->withoutVite()->get('/species?per_page=999999')->assertInertia(fn ($page) => $page
            ->where('speciesMeta.perPage', 1000));
    });

    it('searches case-insensitively and treats LIKE wildcards literally', function () {
        makeSpecies('Dipterocarpus alatus');
        makeSpecies('Shorea robusta');

        $this->actingAs($this->user)->withoutVite()->get('/species?q=DIPTERO')->assertInertia(fn ($page) => $page
            ->has('species', 1)->where('species.0.scientific_name', 'Dipterocarpus alatus'));

        // "%" would match everything if it were passed through as a wildcard.
        $this->actingAs($this->user)->withoutVite()->get('/species?q=%25')->assertInertia(fn ($page) => $page
            ->has('species', 0)->where('speciesMeta.total', 0));
    });

    it('filters by attribute: OR within a category, AND across categories', function () {
        $dry = SpeciesAttribute::create(['name' => 'Dry forest', 'category' => 'habitat']);
        $wet = SpeciesAttribute::create(['name' => 'Wet forest', 'category' => 'habitat']);
        $tall = SpeciesAttribute::create(['name' => 'Tall', 'category' => 'height']);

        $a = makeSpecies('Aaa dry');   // dry + tall
        $b = makeSpecies('Bbb wet');   // wet only
        $c = makeSpecies('Ccc both');  // wet + tall
        attachTrait($a, $dry);
        attachTrait($a, $tall);
        attachTrait($b, $wet);
        attachTrait($c, $wet);
        attachTrait($c, $tall);

        $names = fn (string $attrs) => collect($this->actingAs($this->user)->withoutVite()
            ->get("/species?attrs={$attrs}")->viewData('page')['props']['species'])->pluck('scientific_name')->all();

        expect($names("{$dry->attribute_id},{$wet->attribute_id}"))->toBe(['Aaa dry', 'Bbb wet', 'Ccc both']) // OR in category
            ->and($names("{$dry->attribute_id},{$wet->attribute_id},{$tall->attribute_id}"))->toBe(['Aaa dry', 'Ccc both']) // AND across
            ->and($names((string) $tall->attribute_id))->toBe(['Aaa dry', 'Ccc both']);
    });

    it('returns each species\' attribute ids, sheet count and thumbnail fallback', function () {
        $plant = makeSpecies('Dipterocarpus alatus');
        $trait = SpeciesAttribute::create(['name' => 'Tall', 'category' => 'height']);
        attachTrait($plant, $trait);
        makeSheet(['plant_id' => $plant->plant_id, 'sheet_image_path' => 'https://example.test/full.jpg']);
        makeSheet(['plant_id' => $plant->plant_id]);

        $this->actingAs($this->user)->withoutVite()->get('/species')->assertInertia(fn ($page) => $page
            ->where('species.0.sheets_count', 2)
            ->where('species.0.attribute_ids', [$trait->attribute_id])
            ->where('species.0.thumbnail_url', 'https://example.test/full.jpg')
            ->where('attributes.0.name', 'Tall')
            ->where('attributes.0.species_count', 1));
    });

    it('filters by an average measurement range', function () {
        $small = makeSpecies('Aaa small');
        $big = makeSpecies('Bbb big');
        makeSpecies('Ccc unmeasured');

        foreach ([[$small, 5.0], [$big, 50.0]] as [$plant, $area]) {
            $job = ExtractJob::create(['external_job_id' => "job-{$plant->plant_id}", 'job_name' => 'm', 'status' => 'completed']);
            $image = ExtractJobImage::create([
                'job_id' => $job->job_id, 'original_filename' => 'a.jpg', 'stored_path' => 'a.jpg', 'accepted_for_submission' => true,
            ]);
            makeSheet(['plant_id' => $plant->plant_id, 'source_image_id' => $image->image_id]);
            PlantMeasurement::create([
                'job_id' => $job->job_id, 'component_name' => 'leaf', 'component_type' => 'whole_leaf',
                'perimeter' => 10, 'area' => $area, 'aspect_ratio' => '1.5', 'units' => 1, 'conversion_factor' => 1,
            ]);
        }

        $ranges = urlencode(json_encode(['whole_leaf' => ['avg_area' => ['min' => 20, 'max' => 100]]]));

        $this->actingAs($this->user)->withoutVite()->get("/species?ranges={$ranges}")->assertInertia(fn ($page) => $page
            ->has('species', 1)
            ->where('species.0.scientific_name', 'Bbb big')
            ->where('species.0.measurements.leaf_whole.avg_area', 50)   // legacy whole_leaf rows and URLs map onto leaf_whole
            ->where('speciesMeta.total', 1));

        // Species with no measurements never satisfy a range; malformed ranges are ignored, not a 500.
        $this->actingAs($this->user)->withoutVite()->get('/species?ranges=not-json')->assertOk()
            ->assertInertia(fn ($page) => $page->where('speciesMeta.total', 3));
    });
});

describe('specimens tab', function () {
    it('lists newest first with a review status per sheet', function () {
        makeSheet(['scientific_name' => 'Pending sp', 'created_at' => now()->subDays(3)]);
        makeSheet(['scientific_name' => 'Saved sp', 'created_at' => now()->subDays(2), 'last_annotated_at' => now(), 'last_annotated_by' => $this->user->user_id]);
        $draft = makeSheet(['scientific_name' => 'Draft sp', 'created_at' => now()->subDay(), 'last_annotated_at' => now()]);
        OcrAnnotation::create(['herbarium_sheet_id' => $draft->sheet_id, 'status' => 'draft', 'raw_ocr_text' => '', 'annotator_id' => $this->user->user_id]);

        $this->actingAs($this->user)->withoutVite()->get('/species?tab=specimens')->assertOk()->assertInertia(fn ($page) => $page
            ->where('specimens.0.scientific_name', 'Draft sp')
            ->where('specimens.0.review_status', 'draft')   // an open draft beats "saved"
            ->where('specimens.1.review_status', 'saved')
            ->where('specimens.1.last_annotated_by_name', $this->user->name)
            ->where('specimens.2.review_status', 'pending')
            ->where('specimensMeta.total', 3)
            ->where('species', []));
    });

    it('searches scientific name or collector, case-insensitively', function () {
        makeSheet(['scientific_name' => 'Shorea robusta', 'collector_name' => 'Smith']);
        makeSheet(['scientific_name' => 'Hopea odorata', 'collector_name' => 'Jones']);

        $count = fn (string $q) => $this->actingAs($this->user)->withoutVite()->get('/species?tab=specimens&q='.$q)
            ->viewData('page')['props']['specimensMeta']['total'];

        expect($count('SHOREA'))->toBe(1)->and($count('jones'))->toBe(1)->and($count('nothing'))->toBe(0);
    });

    it('"mine" only shows sheets from the user\'s own jobs', function () {
        $other = User::factory()->create();
        foreach ([[$this->user, 'Mine sp'], [$other, 'Theirs sp']] as [$owner, $name]) {
            $job = ExtractJob::create(['external_job_id' => "j-{$name}", 'job_name' => $name, 'status' => 'completed', 'user_id' => $owner->user_id]);
            $image = ExtractJobImage::create(['job_id' => $job->job_id, 'original_filename' => 'a.jpg', 'stored_path' => 'a.jpg', 'accepted_for_submission' => true]);
            makeSheet(['scientific_name' => $name, 'source_image_id' => $image->image_id]);
        }

        $this->actingAs($this->user)->withoutVite()->get('/species?tab=specimens&mine=1')->assertInertia(fn ($page) => $page
            ->has('specimens', 1)->where('specimens.0.scientific_name', 'Mine sp')
            ->where('specimens.0.uploaded_by_user_id', $this->user->user_id));
    });

    it('jumps to the page holding the highlighted sheet', function () {
        foreach (range(1, 5) as $i) {
            makeSheet(['scientific_name' => "Sheet {$i}", 'created_at' => now()->subMinutes(10 - $i)]);
        }
        $oldest = HerbariumSheets::where('scientific_name', 'Sheet 1')->first();

        $this->actingAs($this->user)->withoutVite()
            ->get("/species?tab=specimens&per_page=2&highlight={$oldest->sheet_id}")
            ->assertInertia(fn ($page) => $page->where('specimensMeta.page', 3));

        // An explicit page wins over the highlight.
        $this->actingAs($this->user)->withoutVite()
            ->get("/species?tab=specimens&per_page=2&highlight={$oldest->sheet_id}&page=1")
            ->assertInertia(fn ($page) => $page->where('specimensMeta.page', 1));
    });
});

describe('species detail', function () {
    it('renders an empty state for an unknown species instead of failing', function () {
        $this->actingAs($this->user)->withoutVite()->get('/species/999999')->assertOk()->assertInertia(fn ($page) => $page
            ->component('user/species-detail')->where('species', null)->where('herbariumSheets', []));
    });

    it('shows the species with its sheets and only the matching identification requests', function () {
        $plant = makeSpecies('Dipterocarpus alatus');
        makeSheet([
            'plant_id' => $plant->plant_id, 'scientific_name' => 'Dipterocarpus alatus', 'sheet_image_path' => 'https://example.test/full.jpg',
            'collection_date' => now()->subYear(),
        ]);
        makeSheet(['plant_id' => $plant->plant_id, 'scientific_name' => 'Dipterocarpus alatus', 'collection_date' => now()]);
        makeSheet(['scientific_name' => 'Other species']); // different plant: excluded

        // Matches on the binomial even with authorship; the corrected name wins over the prediction.
        IdentificationRequest::create(['user_id' => $this->user->user_id, 'image_path' => 'a.jpg', 'status' => 'completed', 'predicted_species' => 'Dipterocarpus alatus Roxb.']);
        IdentificationRequest::create(['user_id' => $this->user->user_id, 'image_path' => 'b.jpg', 'status' => 'completed', 'predicted_species' => 'Dipterocarpus alatus', 'corrected_species' => 'Shorea robusta']);
        IdentificationRequest::create(['user_id' => $this->user->user_id, 'image_path' => 'c.jpg', 'status' => 'completed', 'predicted_species' => 'Dipterocarpus alatusx']);

        $this->actingAs($this->user)->withoutVite()->get("/species/{$plant->plant_id}")->assertOk()->assertInertia(fn ($page) => $page
            ->where('species.scientific_name', 'Dipterocarpus alatus')
            ->has('herbariumSheets', 2)
            ->where('herbariumSheets.0.institution_name', 'Test Herbarium') // newest first
            ->has('identificationRequests', 1)
            ->where('identificationRequests.0.image_path', 'a.jpg')
            ->where('synonyms.found', false)
            ->where('measurementAverages', []));
    });
});
