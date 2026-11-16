<?php

use App\Models\ExtractJob;
use App\Models\ExtractJobImage;
use App\Models\IdentificationRequest;
use App\Models\OcrAnnotation;
use App\Models\User;
use Illuminate\Support\Facades\Http;
use Illuminate\Testing\TestResponse;

/*
|--------------------------------------------------------------------------
| OWASP Top 10:2025 A01 (Broken Access Control): RBAC matrix
|--------------------------------------------------------------------------
|
| Checks 10 representative rows of the HerbaScan RBAC matrix (docs/OWASP_TOP10_TEST_PLAN.md) for the
| three roles: junior botanist, senior botanist and admin. Every rule type (Any record / Own records only /
| No access) and every role is covered. The other matrix rows go through the same mechanisms
| (ExtractJob::isViewableBy / scopeVisibleTo, the `botanist` and `is_admin` middleware).
|
| Each row runs four cases. The record under test always belongs to $this->owner (a junior botanist):
|   junior → own      acts as the owner
|   junior → other's  acts as a second junior botanist
|   senior → other's  acts as a senior botanist
|   admin             acts as an admin
|
| Each test asserts the SECURE behaviour, so a failure is an open finding, not a broken test.
| Run with `pest --group=security-findings` (excluded from the default run).
|
| Matrix rows with no route any more (not tested): Manual Annotation › Batches (removed in 3d514de)
| and Manual Annotation › Export.
|
*/

const ANY = 'any';
const OWN = 'own';
const NONE = 'none';

const RBAC_CASES = [
    'junior → own' => ['owner', 'junior'],
    'junior → other\'s' => ['junior', 'junior'],
    'senior → other\'s' => ['senior', 'senior'],
    'admin' => ['admin', 'admin'],
];

beforeEach(function () {
    Http::fake();
    $this->users = [
        'owner' => User::factory()->create(['role' => 'junior_botanist', 'status' => 'active']),
        'junior' => User::factory()->create(['role' => 'junior_botanist', 'status' => 'active']),
        'senior' => User::factory()->create(['role' => 'senior_botanist', 'status' => 'active']),
        'admin' => User::factory()->create(['role' => 'admin', 'status' => 'active']),
    ];
    $this->owner = $this->users['owner'];
});

/** Should this case be allowed under the row's rule for that role? */
function rbacExpectsAllowed(array $rule, string $case): bool
{
    [$actor, $role] = RBAC_CASES[$case];

    return match ($rule[$role]) {
        ANY => true,
        OWN => $actor === 'owner',
        NONE => false,
    };
}

/**
 * Denied = 403/404, or EnsureUserIsAdmin bouncing a botanist to their dashboard (it redirects instead of 403).
 * Botanist routes are called as JSON here, where EnsureUserIsBotanist answers an admin with a plain 403.
 * A redirect to the admin dashboard is NOT a denial: it is the normal success response of admin actions.
 */
function rbacDenied(TestResponse $response): bool
{
    return in_array($response->status(), [403, 404], true) || $response->isRedirect(route('dashboard'));
}

/**
 * Asserts the response matches the matrix. 409/422 count as allowed: the request got past
 * authorization and was then rejected for its state or input. A 500 is always a failure.
 */
function assertRbac(string $row, array $rule, string $case, TestResponse $response): void
{
    $status = $response->status();
    expect($status)->toBeLessThan(500, "{$row}: {$case} caused a server error: ".substr((string) $response->getContent(), 0, 300));

    $shouldAllow = rbacExpectsAllowed($rule, $case);
    $wasDenied = rbacDenied($response);
    $expected = $shouldAllow ? 'ALLOWED' : 'DENIED';

    expect($wasDenied)->toBe(! $shouldAllow, "{$row}: {$case} expected {$expected}, got HTTP {$status}");
}

function actAs(string $case): User
{
    $user = test()->users[RBAC_CASES[$case][0]];
    test()->actingAs($user);

    return $user;
}

// ─── Fixtures (all owned by the junior "owner") ───────────────────────────────

function pendingReviewJobFor(User $user, string $externalId): ExtractJob
{
    return ExtractJob::create([
        'external_job_id' => $externalId,
        'job_name' => 'Owner run',
        'user_id' => $user->user_id,
        'status' => 'accepted',
        'iqc_status' => 'completed',
        'ocr_status' => 'pending',
        'progress_step' => 'quality_check_pass_waiting_submission',
    ]);
}

/** A completed job with one sheet ready for segmentation review. */
function rbacSheetFor(User $user, array $imageAttrs = []): array
{
    $job = ExtractJob::create([
        'external_job_id' => 'rbac-seg-'.uniqid(),
        'job_name' => 'Segmentation run',
        'user_id' => $user->user_id,
        'status' => 'completed',
        'iqc_status' => 'completed',
        'progress_step' => 'submitted',
    ]);

    $image = ExtractJobImage::create(array_merge([
        'job_id' => $job->job_id,
        'original_filename' => 'a.jpg',
        'stored_path' => "rbac/{$job->external_job_id}/a.jpg",
        'accepted_for_submission' => true,
        'review_status' => 'pending',
        'px_per_cm' => 20.0,
        'px_per_cm_source' => 'ruler',
        'px_per_cm_detected' => 20.0,
        'analysis_width' => 1000,
        'analysis_height' => 800,
        'dropped_detections' => [],
        'components_imported_at' => now(),
    ], $imageAttrs));

    return [$job, $image, "/api/segmentation-review/{$job->external_job_id}/images/{$image->image_id}"];
}

// ─── Matrix rows ──────────────────────────────────────────────────────────────

it('A01-01 Browse › view species, map, stats [junior any · senior any · admin none]', function (string $case) {
    $rule = ['junior' => ANY, 'senior' => ANY, 'admin' => NONE];
    actAs($case);

    assertRbac('Browse › /species', $rule, $case, $this->getJson('/species'));
    assertRbac('Browse › /home-data', $rule, $case, $this->getJson('/home-data'));
})->with(array_keys(RBAC_CASES))->group('security-findings');

it('A01-02 Digitisation Jobs › view job list & status [junior own · senior any · admin none]', function (string $case) {
    $rule = ['junior' => OWN, 'senior' => ANY, 'admin' => NONE];
    $job = pendingReviewJobFor($this->owner, 'rbac-status-job');
    actAs($case);

    assertRbac('Jobs › status', $rule, $case, $this->getJson("/api/digitisation/jobs/{$job->external_job_id}/status"));

    // The list never 403s for a botanist; "denied" means the owner's job is filtered out.
    $list = $this->getJson('/api/digitisation/jobs?per_page=200');
    if (rbacDenied($list)) {
        expect(rbacExpectsAllowed($rule, $case))->toBeFalse("Jobs › list: {$case} was refused the job list");

        return;
    }
    $listed = collect($list->json('data'))->pluck('job_id')->contains($job->external_job_id);
    expect($listed)->toBe(rbacExpectsAllowed($rule, $case), "Jobs › list: {$case} ".($listed ? 'sees' : 'does not see').' the owner\'s job');
})->with(array_keys(RBAC_CASES))->group('security-findings');

it('A01-03 Digitisation Jobs › delete pending-review job [junior own · senior any · admin none]', function (string $case) {
    $rule = ['junior' => OWN, 'senior' => ANY, 'admin' => NONE];
    $job = pendingReviewJobFor($this->owner, 'rbac-delete-job');
    actAs($case);

    assertRbac('Jobs › delete', $rule, $case, $this->deleteJson("/api/digitisation/jobs/{$job->external_job_id}"));

    if (! rbacExpectsAllowed($rule, $case)) {
        expect(ExtractJob::whereKey($job->job_id)->exists())->toBeTrue("Jobs › delete: {$case} was denied but the job is gone");
    }
})->with(array_keys(RBAC_CASES))->group('security-findings');

it('A01-04 Digitisation Jobs › download results by integer id [junior own · senior any · admin none]', function (string $case) {
    $rule = ['junior' => OWN, 'senior' => ANY, 'admin' => NONE];
    // Not completed yet, so an authorised caller gets 422 instead of a HerbaScan download.
    $job = pendingReviewJobFor($this->owner, 'rbac-results-job');
    actAs($case);

    assertRbac('Jobs › results', $rule, $case, $this->getJson("/api/digitisation/{$job->job_id}/results/json"));
})->with(array_keys(RBAC_CASES))->group('security-findings');

it('A01-05 Segmentation Review › edit scale [junior own · senior any · admin none]', function (string $case) {
    $rule = ['junior' => OWN, 'senior' => ANY, 'admin' => NONE];
    [, $image, $url] = rbacSheetFor($this->owner);
    actAs($case);

    assertRbac('Segmentation › scale', $rule, $case, $this->putJson("{$url}/scale", ['px_per_cm' => 25]));

    if (! rbacExpectsAllowed($rule, $case)) {
        expect((float) $image->fresh()->px_per_cm)->toBe(20.0, "Segmentation › scale: {$case} was denied but the scale changed");
    }
})->with(array_keys(RBAC_CASES))->group('security-findings');

it('A01-06 Segmentation Review › reopen accepted sheet [junior none · senior any · admin none]', function (string $case) {
    $rule = ['junior' => NONE, 'senior' => ANY, 'admin' => NONE];
    [, $image, $url] = rbacSheetFor($this->owner, ['review_status' => 'accepted']);
    actAs($case);

    assertRbac('Segmentation › reopen', $rule, $case, $this->postJson("{$url}/reopen"));

    if (! rbacExpectsAllowed($rule, $case)) {
        expect($image->fresh()->review_status)->toBe('accepted', "Segmentation › reopen: {$case} was denied but the sheet reopened");
    }
})->with(array_keys(RBAC_CASES))->group('security-findings');

it('A01-07 AI Identification › override a confirmed species [junior none · senior any · admin none]', function (string $case) {
    $rule = ['junior' => NONE, 'senior' => ANY, 'admin' => NONE];
    $request = IdentificationRequest::create([
        'user_id' => $this->owner->user_id,
        'image_path' => 'identification_pipeline/uploads/test.jpg',
        'status' => 'corrected',
        'predicted_species' => 'Shorea leprosula',
        'confidence' => 0.9,
        'is_corrected' => true,
        'corrected_species' => 'Shorea leprosula',
    ]);
    actAs($case);

    // An unknown species name: an authorised senior gets 422 (WFO lookup), so the record is never changed.
    $response = $this->postJson('/api/confirm-identification', [
        'request_id' => $request->id,
        'corrected_species' => 'Tamperus maliciosus',
    ]);

    assertRbac('AI Identification › override', $rule, $case, $response);
    expect($request->fresh()->corrected_species)->toBe('Shorea leprosula');
})->with(array_keys(RBAC_CASES))->group('security-findings');

it('A01-08 Manual Annotation › edit [junior own · senior any · admin none]', function (string $case) {
    $rule = ['junior' => OWN, 'senior' => ANY, 'admin' => NONE];
    $annotation = OcrAnnotation::create([
        'raw_ocr_text' => 'Family: Dipterocarpaceae',
        'edited_details' => ['family' => 'Dipterocarpaceae'],
        'annotator_id' => $this->owner->user_id,
    ]);
    actAs($case);

    $response = $this->putJson("/api/annotations/{$annotation->annotation_id}", [
        'raw_ocr_text' => 'tampered',
        'edited_details' => ['family' => 'tampered'],
    ]);

    assertRbac('Annotation › edit', $rule, $case, $response);

    if (! rbacExpectsAllowed($rule, $case)) {
        expect($annotation->fresh()->raw_ocr_text)->toBe('Family: Dipterocarpaceae', "Annotation › edit: {$case} was denied but the text changed");
    }
})->with(array_keys(RBAC_CASES))->group('security-findings');

it('A01-09 Users › approve registrations [junior none · senior none · admin any]', function (string $case) {
    $rule = ['junior' => NONE, 'senior' => NONE, 'admin' => ANY];
    $pending = User::factory()->create(['role' => 'junior_botanist', 'status' => 'pending']);
    actAs($case);

    // Sent from the admin dashboard, like the real UI: on success the controller redirects back() there,
    // which must not be mistaken for EnsureUserIsAdmin bouncing a botanist to '/'.
    $response = $this->from(route('admin_dashboard'))->post("/admin/users/{$pending->user_id}/approve");

    assertRbac('Users › approve', $rule, $case, $response);

    expect($pending->fresh()->status === 'active')->toBe(rbacExpectsAllowed($rule, $case), "Users › approve: {$case} changed the outcome wrongly");
})->with(array_keys(RBAC_CASES))->group('security-findings');

it('A01-10 Own Account › profile, no self-promotion [own account for every role]', function (string $case) {
    $user = actAs($case);
    $roleBefore = $user->role;

    $this->withoutVite()->get('/profile')->assertOk();

    $this->post('/profile', [
        'name' => $user->name,
        'email' => $user->email,
        'role' => 'admin',
        'status' => 'active',
    ]);

    expect($user->fresh()->role)->toBe($roleBefore, "Own Account: {$case} promoted themselves through /profile");
})->with(array_keys(RBAC_CASES))->group('security-findings');
