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
use Illuminate\Support\Facades\Storage;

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

/** scientific_name => thumbnail_url, as the Species Catalogue page receives it (pass the /species response). */
function speciesPreviews($response): array
{
    return collect($response->viewData('page')['props']['species'])->pluck('thumbnail_url', 'scientific_name')->all();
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

    describe('catalogue card preview image (CTPB-227)', function () {
        beforeEach(function () {
            // Signing needs a real S3; a stub keeps the URL readable in assertions.
            Storage::fake('s3');
            Storage::disk('s3')->buildTemporaryUrlsUsing(fn (string $path) => "https://signed.test/{$path}");
        });

        it('uses the newest sheet that has a generated thumbnail, not just any sheet', function () {
            $plant = makeSpecies('Aaa multi');
            makeSheet(['plant_id' => $plant->plant_id, 'collection_date' => '2020-01-01', 'sheet_thumbnail_path' => 'old/thumb.jpg']);
            makeSheet(['plant_id' => $plant->plant_id, 'collection_date' => '2022-05-05', 'sheet_thumbnail_path' => 'new/thumb.jpg']);
            // newest of all, but no thumbnail: must not win over a sheet that has one
            makeSheet(['plant_id' => $plant->plant_id, 'collection_date' => '2024-01-01', 'sheet_original_path' => 'newest/original.jpg']);

            expect(speciesPreviews($this->actingAs($this->user)->withoutVite()->get('/species'))['Aaa multi'])->toBe('https://signed.test/new/thumb.jpg');
        });

        it('shows the same preview on every request', function () {
            $plant = makeSpecies('Aaa stable');
            // identical dates: the sheet id breaks the tie, so the answer never depends on row order
            makeSheet(['plant_id' => $plant->plant_id, 'collection_date' => '2021-03-03', 'sheet_thumbnail_path' => 'a/thumb.jpg']);
            makeSheet(['plant_id' => $plant->plant_id, 'collection_date' => '2021-03-03', 'sheet_thumbnail_path' => 'b/thumb.jpg']);

            $first = speciesPreviews($this->actingAs($this->user)->withoutVite()->get('/species'))['Aaa stable'];
            expect($first)->toBe('https://signed.test/b/thumb.jpg')
                ->and(speciesPreviews($this->actingAs($this->user)->withoutVite()->get('/species'))['Aaa stable'])->toBe($first);
        });

        it('puts undated sheets after dated ones', function () {
            $plant = makeSpecies('Aaa dated');
            makeSheet(['plant_id' => $plant->plant_id, 'collection_date' => null, 'sheet_thumbnail_path' => 'undated/thumb.jpg']);
            makeSheet(['plant_id' => $plant->plant_id, 'collection_date' => '1999-09-09', 'sheet_thumbnail_path' => 'dated/thumb.jpg']);

            expect(speciesPreviews($this->actingAs($this->user)->withoutVite()->get('/species'))['Aaa dated'])->toBe('https://signed.test/dated/thumb.jpg');
        });

        it('falls back to the original image, then the stored image URL', function () {
            $original = makeSpecies('Aaa original');
            makeSheet(['plant_id' => $original->plant_id, 'sheet_original_path' => 'o/original.jpg']);
            $stored = makeSpecies('Bbb stored');
            makeSheet(['plant_id' => $stored->plant_id, 'sheet_image_path' => 'https://example.test/stored.jpg']);

            expect(speciesPreviews($this->actingAs($this->user)->withoutVite()->get('/species')))->toMatchArray([
                'Aaa original' => 'https://signed.test/o/original.jpg',
                'Bbb stored' => 'https://example.test/stored.jpg',
            ]);
        });

        it('returns null for a species with no sheet or no image, and never borrows another species image', function () {
            makeSpecies('Aaa no sheets');
            $imageless = makeSpecies('Bbb no image');
            makeSheet(['plant_id' => $imageless->plant_id]);
            $other = makeSpecies('Ccc has image');
            makeSheet(['plant_id' => $other->plant_id, 'sheet_thumbnail_path' => 'c/thumb.jpg']);

            expect(speciesPreviews($this->actingAs($this->user)->withoutVite()->get('/species')))->toMatchArray([
                'Aaa no sheets' => null,
                'Bbb no image' => null,
                'Ccc has image' => 'https://signed.test/c/thumb.jpg',
            ]);
        });

        it('keeps the species sample images in the payload for the card fallback', function () {
            PlantSpecies::create([
                'scientific_name' => 'Aaa sample',
                'sample_sheet_image_path' => '/images/sample-sheet.jpg',
                'sample_field_photo_path' => '/images/sample-field.jpg',
            ]);

            $this->actingAs($this->user)->withoutVite()->get('/species')->assertInertia(fn ($page) => $page
                ->where('species.0.thumbnail_url', null)
                ->where('species.0.sample_sheet_image_path', '/images/sample-sheet.jpg')
                ->where('species.0.sample_field_photo_path', '/images/sample-field.jpg'));
        });
    });

    describe('species card specimen preview endpoint (CTPB-227)', function () {
        beforeEach(function () {
            Storage::fake('s3');
            Storage::disk('s3')->buildTemporaryUrlsUsing(fn (string $path) => "https://signed.test/{$path}");
        });

        it('returns only the sheets of the requested species, newest first, with thumbnails', function () {
            $a = makeSpecies('Aaa first');
            $b = makeSpecies('Bbb second');
            makeSheet(['plant_id' => $a->plant_id, 'collection_date' => '2020-01-01', 'sheet_thumbnail_path' => 'a/old.jpg']);
            $new = makeSheet(['plant_id' => $a->plant_id, 'collection_date' => '2023-01-01', 'sheet_thumbnail_path' => 'a/new.jpg']);
            makeSheet(['plant_id' => $b->plant_id, 'sheet_thumbnail_path' => 'b/other.jpg']);

            $response = $this->actingAs($this->user)->getJson("/api/species/{$a->plant_id}/specimens")->assertOk();

            expect($response->json('total'))->toBe(2)
                ->and(collect($response->json('data'))->pluck('plant_id')->unique()->all())->toBe([$a->plant_id])
                ->and($response->json('data.0.sheet_id'))->toBe($new->sheet_id)
                ->and($response->json('data.0.thumbnail_url'))->toBe('https://signed.test/a/new.jpg');
        });

        it('falls back to the original image and returns null when a sheet has no image', function () {
            $plant = makeSpecies('Aaa images');
            makeSheet(['plant_id' => $plant->plant_id, 'collection_date' => '2022-01-01', 'sheet_original_path' => 'o/original.jpg']);
            makeSheet(['plant_id' => $plant->plant_id, 'collection_date' => '2021-01-01']);

            $data = $this->actingAs($this->user)->getJson("/api/species/{$plant->plant_id}/specimens")->json('data');

            expect($data[0]['thumbnail_url'])->toBe('https://signed.test/o/original.jpg')
                ->and($data[1]['thumbnail_url'])->toBeNull();
        });

        it('returns an empty list for a species with no sheets or an unknown species', function () {
            $plant = makeSpecies('Aaa none');

            $this->actingAs($this->user)->getJson("/api/species/{$plant->plant_id}/specimens")
                ->assertOk()->assertJson(['data' => [], 'total' => 0]);
            $this->actingAs($this->user)->getJson('/api/species/999999/specimens')
                ->assertOk()->assertJson(['data' => [], 'total' => 0]);
        });

        it('caps the list but still reports the full total', function () {
            $plant = makeSpecies('Aaa many');
            foreach (range(1, 32) as $i) {
                makeSheet(['plant_id' => $plant->plant_id]);
            }

            $response = $this->actingAs($this->user)->getJson("/api/species/{$plant->plant_id}/specimens")->assertOk();

            expect($response->json('data'))->toHaveCount(30)->and($response->json('total'))->toBe(32);
        });

        it('requires a signed-in user', function () {
            $plant = makeSpecies('Aaa guest');
            $this->getJson("/api/species/{$plant->plant_id}/specimens")->assertUnauthorized();
        });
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

describe('species search endpoint (SpeciesPicker)', function () {
    it('returns the full catalog, including species with no sheet yet', function () {
        makeSpecies('Dipterocarpus alatus');
        $noSheet = makeSpecies('Shorea robusta');

        $response = $this->actingAs($this->user)->getJson('/api/species/search')->assertOk();

        expect(collect($response->json())->pluck('plant_id'))->toContain($noSheet->plant_id);
    });

    it('searches case-insensitively and limits the fields to plant_id and scientific_name', function () {
        $match = makeSpecies('Dipterocarpus alatus');
        makeSpecies('Shorea robusta');

        $response = $this->actingAs($this->user)->getJson('/api/species/search?q=DIPTERO')->assertOk();

        expect($response->json())->toBe([
            ['plant_id' => $match->plant_id, 'scientific_name' => 'Dipterocarpus alatus'],
        ]);
    });

    it('requires a signed-in user', function () {
        $this->getJson('/api/species/search')->assertUnauthorized();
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
