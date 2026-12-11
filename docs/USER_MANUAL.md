# HerBioScan User Manual

This manual is for people **using** the HerBioScan herbarium digitisation platform —
botanists and administrators — not for developers setting it up. If you're looking for
installation/deployment instructions instead, see `handover/QUICKSTART.md`.

This covers account creation and roles, the dashboard, personal account settings, the
full digitisation process end to end, browsing/correcting the resulting catalogue,
generating printable labels, the map/statistics/species-distribution pages, species
identification with its own history, and the admin-only pages.

---

## 1. Creating an Account

1. Go to the site's **Register** page.
2. Enter your email address. That's the only thing you need to provide — you won't be
   asked to choose a name or a password at this stage.
3. Submit the form. You'll see a confirmation that your request has been received.

**Your account is not active yet.** Every new account starts in a **pending** state and
must be approved by an administrator before you can log in. There's no self-service way
around this — if you try to log in before you're approved, you'll see a message telling
you your account is awaiting administrator approval.

### What happens after you register

- An administrator reviews pending account requests and either **approves** or
  **declines** them.
- **If approved**: you'll receive an email with a link to set your password. This link
  expires after **60 minutes** — if it lapses before you use it, ask an administrator to
  re-approve/resend, or use the "Forgot your password?" link on the login page once your
  account shows as active.
- **If declined**: you'll receive an email letting you know, and the request is removed.

### A note on roles

When you self-register, your account is created as a **Junior Botanist** by default. An
administrator can change this later. There are three roles, and — importantly — **Admin
is not "Senior Botanist plus more."** They're two separate tracks, and the split is
stricter than just "who sees more": **Admin cannot open a single botanical page at
all — not even to just look, and not even their own hypothetical work.** One gate in the
code (a `botanist` check) covers literally every page this manual describes other than
Section 4 (your own account settings) and Section 17 (the Admin-only pages) — the
dashboard, digitisation, segmentation review, the species/specimen catalogue, an
individual specimen's full record, labels, the map, stats, species distribution, and
identification/history, all of it. An Admin account visiting any of those URLs is
quietly redirected to their own dashboard (User Management, Section 17), exactly as if
they were an unrecognised role. Wherever a later section says "Admins only see their
own" or similar, read that as a simplification in this manual's earlier drafts — the
accurate version is "Admins can't reach this page at all," and it's corrected
section-by-section below.

- **Junior Botanist** — full botanist workflow (digitise, review, identify species,
  correct catalogue records, generate labels), but every "my work" list (jobs,
  identification history, annotations, label history) only ever shows **your own**.
- **Senior Botanist** — the same full botanist workflow, plus visibility into
  **everyone's** digitisation jobs, identification history, annotations, and label
  history — not just their own. Senior Botanists are also the only role that can reopen
  a segmentation sheet that's already been marked accepted (Section 7), and the only
  role that can change a species identification that's already been confirmed/corrected
  once (Section 15).
- **Admin** — approves/declines new account requests, creates and edits user accounts
  (including changing someone's role), and controls system-wide settings: which
  digitisation pipeline stages are turned on, and importing the WFO species backbone
  (Section 17). That's the entire job — an Admin account has no path into any botanical
  page, shared or otherwise, so there's no "own work" for an Admin to fall back to either.

The specimen catalogue (Sections 9–10) is a shared collection **among botanists** — any
Junior or Senior Botanist can view and correct any specimen's full record, regardless of
who originally submitted it, with no own-vs-shared split there. That sharing doesn't
extend to Admin accounts, for the same reason nothing else botanical does.

If an administrator creates your account for you directly (rather than you
self-registering), your account skips the pending queue and is active immediately — you'll
receive an invite email with a link to set your password instead.

---

## 2. Logging In

1. Go to the **Login** page and enter your email and password.
2. If your account isn't approved yet, you'll see a message saying so instead of being
   logged in — see [Creating an Account](#1-creating-an-account) above.
3. If two-factor authentication is enabled on your account, you'll be asked for a 6-digit
   code (or a recovery code) after your password is accepted, before you're actually
   signed in.
4. On success, you'll land on your dashboard (or **User Management**, if you're an
   Admin — see Section 17).

**Forgot your password?** Use the "Forgot your password?" link on the login page. You'll
be emailed a reset link if the address matches an account — for privacy, the same message
is shown either way, so don't worry if it doesn't explicitly confirm your email exists.

---

## 3. The Dashboard

This is the landing page you see right after logging in (for botanist roles — an Admin
lands on User Management instead, see Section 17). It's an orientation page, not a
working page — there's nothing to configure here.

- **Specimen gallery carousel** — a rotating preview of a handful of recently/randomly
  saved specimens, giving you a quick visual sense of what's in the collection.
- **Workflow shortcuts** — one-click cards to the main areas of the app (Identify,
  Digitise, Catalogue, Explore the map, Stats) — these just jump you to the pages
  covered elsewhere in this manual.
- **Workflow diagram** — a static image summarising how a specimen moves through the
  system (upload → quality check → colour correction → label/measurement extraction →
  catalogue), matching the process in Sections 5–8.

---

## 4. Personal Account Settings

Click your name/avatar in the sidebar to open your **Profile** page — this is the one
place to manage your own account.

### Your details

- **Name, email, password, profile photo** — edit any of these and save. Changing your
  password requires entering your *current* password correctly first.
- **Email verification badge** — purely informational.

### Preferences

- **Preferred Language** — changes the UI language immediately and is saved to your
  account, so it follows you to any device you log in from. You can also switch
  language from the **sidebar** without opening your Profile.
- **Display Mode (Light/Dark)** — a light/dark toggle sits in the sidebar. Unlike
  language, this is remembered **only in this browser**, not saved to your account —
  switching computers or browsers won't carry your choice over, and you may occasionally
  see a brief flash of the old theme in a popup (like the 2FA QR code dialog below)
  right after switching, until you reload.

### Two-Factor Authentication (2FA)

In the same Profile page:

1. Click **Enable** — you may be asked to re-enter your password first if you haven't
   confirmed it recently (a routine security check, not an error).
2. Scan the QR code with an authenticator app (Google Authenticator, Authy, etc.).
3. Enter the 6-digit code it generates to confirm setup.
4. You'll be given a set of **recovery codes** — save these somewhere safe. If you ever
   lose access to your authenticator app, a recovery code is your only way back in from
   this page alone (see Section 17 for what an Admin can and can't do about a lost 2FA
   device).

Disabling 2FA later is the same section, same password-confirmation step.

---

## 5. Digitising a Specimen

This is the core workflow: turning photos of a herbarium sheet into a structured,
searchable specimen record. Go to the **Digitisation** page in the sidebar to start.

### Step 1 — Name your batch

Give your upload a run name (optional — the system will use a default if you leave it
blank). This helps you find the batch again later in your job history.

### Step 2 — Add your photos

You have two ways to get images into the system:

- **Drag and drop / browse files** directly on the page.
- **Upload from Phone** — click this to get a QR code. Scan it with your phone to open a
  simple capture page there, and every photo you take appears in your batch on the
  desktop in real time, without needing to transfer files yourself.

Accepted formats are JPG, JPEG, PNG, and TIFF, up to 50MB per file.

### Step 3 — Automatic quality check (IQC)

As soon as images are added, each one is automatically checked for quality (blur, poor
lighting, framing, etc.) — you don't need to trigger this yourself. Each photo gets an
accept/reject badge as the check completes.

If you disagree with a decision, you can:
- **Rotate** an image if it was captured sideways or upside down.
- **Force-accept** a rejected image, or **force-reject** an accepted one — your choice
  always overrides the automatic decision.

At least one image must be accepted before you can continue.

### Step 4 — Submit the batch

Once you're happy with the accept/reject results, click **Next Step**. This hands your
accepted images off to the next stages, which run in the background:

- **Colour correction** — normalises colour using the reference colour card in the shot.
- **Label text extraction (OCR)** — reads the specimen label's printed/handwritten text.
- **Plant measurements** — detects the leaf/plant and the ruler in the photo to calculate
  measurements.

You don't need to wait on this page — you'll be taken straight to the review screen,
and you can also come back to it later from the **Job** page (see below).

### Checking on a batch later

Use the **Job** page in the sidebar to see every batch you've submitted (or, if you're a
Senior Botanist, everyone's — Admin accounts can't reach this page at all, see the role
note in Section 1), filterable by status:

- **Pending Review** — quality-checked but not yet submitted for processing.
- **In Progress** — colour correction / OCR / measurements still running.
- **Completed** — finished and ready to review.
- **Failed** — something went wrong; a **Retry** button is available here.

From this page you can resume an unfinished batch's review-and-submit flow without going
back to the Digitisation page, or remove a batch that's still only at the pending-review
stage (nothing has been processed yet, so there's nothing lost by deleting it).

---

## 6. Reviewing OCR Results and Specimen Details

After you submit a batch, you land on the **Digitisation Review** screen. Colour
correction, label text extraction (OCR), and plant measurements are all still running in
the background at this point — the page checks on their progress automatically every few
seconds, so you don't need to refresh it yourself. If nothing has finished after about 10
minutes, a banner appears telling you the job may be stuck.

For each accepted image, you'll see:

- **Original vs. colour-corrected comparison** — a toggle (with a compare view) just
  below the photo switches between the two versions.
- **Raw extracted text** — exactly what the OCR engine read off the label, unedited, for
  reference.
- **Editable fields** — species, genus, locality, collection date, country, coordinates,
  and other label details, pre-filled from what OCR extracted. Correct anything that's
  wrong directly in these fields:
  - **Country** is chosen from a country picker rather than typed free-hand.
  - **Coordinates** can be typed, or picked from a small embedded map — picking from the
    map is more reliable, since a free-typed coordinate in an unusual format (e.g. with
    `°`/`N`/`S`) may not be understood.
  - **Collection date** uses separate year/month/day selectors rather than free text.

### Saving

Click **Save** — in the Details card's footer for the image you're editing — once its
details look right. This is not a draft — saving is what actually adds (or updates) this
specimen in the herbarium catalogue. There's no separate "publish" step beyond this.

- If the species name you typed isn't recognised by the species catalogue, you'll see a
  warning next to Save — your other edits are still saved; only the species link is
  affected.
- Made a mistake and want to undo adding this image as a specimen? Use **Remove Sample**
  (next to Save) to unlink it. You can edit and save again afterward.

**Note:** an image that was rejected during the quality-check step never appears on this
review screen at all — if you need to recover a photo that was mistakenly rejected, you
have to go back and fix that before you submit the batch (see
[Digitising a Specimen, Step 3](#step-3--automatic-quality-check-iqc)); it can't be
recovered from this review screen.

## 7. Reviewing Plant Component (Segmentation) Measurements

If your batch includes plant measurements, you can open the **Segmentation Review**
screen (linked from the review page or your Job list) to check what the measurement
engine detected on each sheet — leaf/plant outlines and the measurements calculated from
them.

- Sheets are listed with the ones **needing attention first** — no detection found, a
  low-confidence detection, or a detection that was dropped.
- Selecting a sheet shows the original photo with the detected outline(s) drawn on top.
- For each detected component, you can:
  - **Accept** it if it looks correct.
  - **Reopen** one that's already been accepted, to make further changes — restricted to
    Senior Botanists specifically, see below.
  - **Delete** a wrong detection — this happens immediately with no confirmation prompt,
    but it's just as immediately reversible: a **Restore** button for it appears right
    away in a "deleted" panel.
  - Adjust the **scale** (the ruler reading) if it was measured incorrectly.
- If a leaf wasn't detected at all, or the outline is clearly wrong, you can draw a box
  around it yourself and submit it for **re-segmentation** — this sends just that region
  back to be re-measured. This runs in the background and the page updates automatically
  once it's done (this can take a little while).

**Who can even open this page:** only the job's own owner, or a Senior Botanist looking
at anyone's job (same shared-visibility rule as the Job page above). Anyone else trying
the URL — a Junior Botanist looking at someone else's job, or an Admin account entirely —
gets a plain "not found," not an "access denied": there's no way to tell from the page
itself whether a job never existed or you're just not allowed to see it.

**Within a job you can open**, accepting, deleting, restoring a detection, adjusting
scale, and submitting a re-segmentation are all available to you. **Reopening an
already-accepted sheet is the one further-restricted action: Senior Botanist only** —
even the job's own owner can't reopen their own accepted sheet unless they're also a
Senior Botanist. If you need one reopened and you're not a Senior Botanist, ask one to
do it. (The server's own error message for this one action still says "senior botanists
or admins can reopen" — that wording is stale; in practice an Admin account can't reach
this page in the first place, so it can't do this either.)

## 8. Saving and Viewing in the Gallery

Clicking **Save** on the review screen (Section 6) is the one action that adds a
specimen to the Herbarium Gallery — there's no separate publish button, and it happens
per image, not once for the whole batch.

Once you've saved the images you care about:

- Click **View in Gallery** to jump straight to the Specimens view of the Species
  Catalogue, with the specimen you just saved already in view.
- Newly saved specimens also show up in the **Herbarium Gallery** carousel on the
  dashboard — a rotating preview of recently added specimens.
- To find a specimen again later, go to the **Species** page, switch to the
  **By Specimen** view, and either search by species/collector name or tick
  **My uploads only** to see just your own work.

---

## 9. Species & Specimen Catalogue

The **Species** page is the searchable catalogue for everything that's been saved —
every specimen you and your colleagues have digitised, grouped two different ways via
two tabs at the top. (Admin accounts can't reach this page, or any page in this and the
next section — see the role note in Section 1.)

### By Species vs. By Specimen

- **By Species** — one row per plant species, not per photo. Each row shows a
  representative thumbnail, the scientific name, how many specimens have been recorded
  under it, and average measurements where available (e.g. typical leaf dimensions).
  Use this view when you're interested in a species as a whole, not one particular
  sheet.
- **By Specimen** — one row per individual digitised sheet. Each row shows its own
  thumbnail, species name, and collector. This is the view "View in Gallery" takes you
  to, and it's where **My uploads only** (see below) applies.

Switching tabs re-runs the search, so filters/search text you had set don't carry over
between the two.

### Search and filters

- **Search box** — on the Species tab, searches scientific names; on the Specimen tab,
  searches by species name or collector name.
- **My uploads only** (Specimen tab only) — restricts the list to specimens from jobs
  you personally submitted.
- **Filter drawer** (Species tab only):
  - **Attribute checkboxes**, grouped by category (e.g. leaf shape, flower colour).
    Ticking more than one box *within* the same category is an OR match (either one
    counts); ticking boxes *across* different categories is an AND match (a species
    must satisfy every category you've touched).
  - **Measurement range sliders** — filter species by a typical measurement range for a
    given plant part (e.g. "leaf length between 5–10 cm").
- **Grid / List** view toggle — Grid shows a manageable page of results at a time; List
  tries to show everything matching your current search/filters on one page. If a
  search matches an unusually large number of species/specimens (over ~1000), List view
  may not show every single result even though more technically exist — narrow your
  search with a filter or search term if you suspect something's missing.
- An **"Edited"** badge on a specimen row means someone has corrected its details since
  it was first saved (see Section 10 for what that history looks like).

### Individual species pages

Clicking a row on the **By Species** tab opens that species' own dedicated page — a
read-only overview, not an editing screen:

- A representative photo and quick stats: how many specimens and identification
  requests reference this species, plus any known **synonyms** from the WFO species
  catalogue (e.g. "this is the currently accepted name" vs. "this name is an outdated
  synonym of X").
- **Species averages** — measurements averaged across every recorded sample, broken
  down by plant part.
- **Leaf comparison** — the species' segmented leaves, grouped by **country** or
  **region** (your choice under *Compare by*), shown as two groups side by side with all
  leaves cut out of their sheets at one scale, plus area/perimeter/aspect-ratio
  statistics for each group. A country filter lets you compare two regions of one
  country. By default it shows representative leaves (nearest the median, one per
  specimen); *Show all leaves* lists every one, and *Include partial leaves* adds partly
  visible leaves (which are never averaged). Leaves from specimens with no country or
  region recorded can't be grouped — the page says how many were left out, and adding a
  location to those specimens brings them in.
- **Leaf size over time** — each dot is one dated sheet's average whole-leaf area,
  compared between a "historical" and a "recent" period, with the change in average
  area. It needs measured sheets from at least two collection years; with only a few
  sheets in a period, treat the result as indicative only. A **Verified only** switch
  restricts the leaf views to verified measurements.
- Two separate, paginated galleries: every **digitised sheet** recorded under this
  species, and every **identification request** that matched it — each card links back
  to that record's own full page (Sections 10 and 16 respectively).
- **Compare with…** — opens the side-by-side species comparison below.

One quirk worth knowing: the quick stat cards at the very top only ever show
whole-leaf measurements — if a species has only been measured by blade/petiole so far
(no whole-leaf samples), those top cards show "—" even though the full **Species
averages** section further down the page has real numbers for those other parts. Not
missing data, just a different section.

To correct anything you see here, go to the specific specimen's full record (next
section) — this overview page itself has no edit controls.

### Comparing two species

From a species page, click **Compare with…** to open **Compare species**, which puts two
species side by side. Pick a species in each slot (they must be different — the page
tells you if both slots hold the same one or one wasn't found). Rows line up across the
two columns so each trait can be read straight across:

- **Measured from specimen images** — whole-leaf mask measurements for each species
  (number of leaves and specimens, then area, perimeter and aspect ratio as mean ± SD
  with the range below). Descriptive only; "not measured" means no measurement exists.
- **From species descriptions** — recorded characters of each species (not measured from
  the photos). Rows where the two species differ are highlighted, and each category has
  an info button explaining what it means. "Not recorded" means the species data has no
  value for it.
- **Representative whole leaves** — up to four per species, nearest the species' median
  area, one per specimen, drawn at one scale for both species so sizes are directly
  comparable.
- **Regions** — you can limit both species to the regions they share, so the comparison
  uses like-for-like locations.

## 10. Viewing and Correcting a Specimen's Full Record

Clicking into a specimen (from the gallery, the Specimen tab, or the dashboard) opens
its **full record** — this is the per-field view the Species Catalogue only summarises.

You'll see:

- The **specimen photo**, with zoom/pan, and an **original/colour-corrected toggle** if
  colour correction was applied to it.
- A **metadata grid** with every recorded field: species, family, collector, country,
  collection date, institution, address, habitat, locality, and description. A field
  with no data shows as "unknown"/"not available" rather than being left blank.
- A **predicted habitat map**, only shown when the specimen's species has enough
  occurrence data to generate one.
- An **edit history** — every correction ever made to this specific record, newest
  first, each one showing who made it and exactly which fields changed (old value →
  new value). If nobody's corrected anything yet, this is simply empty.

### Correcting a record

Click **Edit** to open this specimen in the annotation tool. It opens pre-filled with
the record's current field values side-by-side with the original raw OCR text, so you
can compare what was extracted against what it should say. Fix whatever's wrong —
including re-picking coordinates on the embedded map if the location is off — and click
**Save/Update**.

This writes straight back to the real specimen record (not a draft copy) and adds a new
entry to the edit history you just looked at, crediting it to your account. Since
specimens are a shared collection rather than personal uploads, any Junior or Senior
Botanist can view a specimen's full record and its edit history, and correct it — it
isn't limited to whoever originally submitted it (Admin accounts, again, can't reach
this page at all).

Right next to **Edit** is a **Generate Label** button — covered in the next section.

---

## 11. Generating a Printable Label

The **Labels** page turns a specimen's data into a filled-in, printable PDF label, sized
to match standard herbarium sheet labels.

### Getting there

- From the sidebar, **Labels** opens a blank generator where you pick a specimen
  yourself.
- From a specimen's full record (Section 10), **Generate Label** jumps straight into the
  generator with that specimen already loaded — no picking required.

### Filling in the label

There are two modes:

- **Existing** — pick a previously digitised specimen from a searchable picker. Its
  stored fields (species, collector, locality, date, etc.) fill the label automatically.
- **Manual** — type every field in yourself, for a label that doesn't correspond to an
  already-digitised specimen.

Not every field on a specimen's record appears on the label — the template only has room
for what a physical herbarium label traditionally shows (for instance, genus, region,
and country are left off, since locality/species already cover that).

As you edit fields, a **live preview** updates automatically after a brief pause — what
you see is exactly what will print. You can also choose a label **size preset** or set a
custom width/height before generating; this doesn't carry over between visits, so check
it each time.

### Downloading

Click **Generate** to download the finished PDF to your device. Every label you generate
is also logged in the **History** tab, so you (and, if you're a Senior Botanist, your
teammates too) can see what's been printed and when. Junior Botanists only see their own
generation history here; Senior Botanists see everyone's. (Admin accounts can't reach
the Labels page at all.)

---

## 12. The Specimen Map

The **Map** page (under the sidebar's **Maps** group) plots every geotagged specimen on
an interactive map — useful for browsing collections by location rather than by name.
(Admin accounts can't reach this page, same as the catalogue above.)

- **Pins and clusters** — specimens close together at the current zoom level are grouped
  into a single cluster marker; zoom in to split them apart. Click a cluster to pick one
  specimen from the group, or click a single pin directly.
- **Heatmap toggle** — switches from individual pins to a density heatmap, useful for
  spotting collection hotspots at a glance. Note: the heatmap always reflects the full
  collection, even if you have a search or year filter active.
- **Hide approximate** — many older sheets only have the centre point of their country or
  state as coordinates, not a real collection spot. These "approximate" locations are
  **hidden by default**, and a note on the map says how many are hidden. Switch **Hide
  approximate** off to show them as well.
- **Search box** — filters pins by specimen/species name as you type.
- **Year slider** — filter to a single year or a year range using the toggle next to it.
- **Terrain/vector basemap toggle** — switches the background map style; both work
  without an internet connection, since the basemap is bundled with the app rather than
  loaded from an online map service.
- **Clicking a specimen** opens a small detail panel with its key details and a
  **View Details** button that takes you to that specimen's full record (Section 10).

## 13. The Statistics Page

The **Statistics** page (sidebar: **Stats**) is a reporting dashboard over the whole
collection — read-only, nothing here can be edited. (Admin accounts can't reach this
page either, despite it being read-only — the same blanket rule as the rest of this
section, see Section 1.)

- **Filter bar** — narrow everything on the page by country and/or "has coordinates."
  Changing a filter refreshes every chart and the table together.
- **Stat cards** (Total / Coordinates / Images) — quick top-line counts. The
  Coordinates and Images cards each have a small switch to toggle which related number
  they're showing (e.g. "with" vs. "without").
- **Activity chart** — specimens collected per year, across the whole collection (or
  your current filter).
- **Top Species / Top Collectors / By Country** — three bar charts, each showing the top
  10 for that category.
- **Seasonality heatmap** — a grid of decade × month, showing when specimens were
  typically collected; use the century selector above it to look at a different era.
- **Records table** — a sortable, paginated list of individual specimens matching your
  current filter. Click any column header to sort by it, or click a row to open that
  specimen's full record (Section 10).

---

## 14. Species Distribution Maps — A Deep Dive

The **Species Distribution** page (sidebar: **Maps → Species Distribution**) is a
different, more specialised map from the specimen locator in Section 12 — instead of
showing *where specimens were collected*, it shows *where a species is predicted to be
able to live*, based on a statistical model trained on climate and environmental data.
This is powered by what the project calls **SDM** — Species Distribution Modelling.
(Admin accounts can't reach this page, same as everywhere else in this section.)

### The core idea, in plain terms

A species distribution model doesn't just connect the dots between known sightings. It
learns the climate/environmental conditions at every place the species has actually been
recorded (temperature, rainfall, elevation, and similar variables), then predicts a
**suitability score for every point on the map** — including places nobody has ever
recorded the species, if the conditions there look similar enough to where it's known to
grow. The result is a continuous probability surface, not a simple "seen here / not seen
here" map.

### Picking a species

Use the dropdown at the top to choose a species. Only species with a published model
appear in this list — if a species you expect isn't there, no model has been generated
for it yet (this is a data-availability question, not something you can fix from this
page).

### Reading the map

- **The coloured suitability layer** is the model's prediction itself — generally, a
  stronger/warmer colour means conditions there are more suitable for the species,
  fading out toward areas the model considers unsuitable. Check the **legend** to see
  exactly what the colour scale means for the current view.
- **Red occurrence points** are the real, actual recorded sightings/specimens used to
  train the model — these are ground truth, not predictions. Comparing the dots against
  the coloured layer is a good sanity check: dense dots should generally sit inside
  warmer-coloured areas.
- **Reset View** snaps the map back to fit the whole predicted range, if you've panned
  or zoomed away from it.

### Current vs. future scenarios

Besides today's prediction, the page can show **future projections** — the same
suitability model re-run against projected future climate data. Switching to "Future"
mode reveals additional pickers:

- **Time period** — which future decade/period the projection is for.
- **Emissions scenario** — which climate-change trajectory (e.g. a lower- vs.
  higher-emissions future) the projection assumes.
- **Climate model (GCM)** — which underlying global climate model generated the
  projected conditions; different models can disagree somewhat, which is normal and
  expected for climate projections.

Not every species necessarily has future projections available — if the pickers are
empty or limited, that species simply hasn't had that extra modelling step run for it.

### Checking environmental conditions at a point

Click anywhere on the map (inside or outside the suitability layer) to open the
**Environmental Conditions** panel. This looks up the actual underlying climate/
environmental variables at that exact point (temperature, precipitation, and similar
measures) and lists them — useful for understanding *why* the model rated a location the
way it did, not just trusting the colour alone.

- Clicking a point with no usable data (e.g. out in the open ocean, or outside the
  modelled region) won't return anything meaningful — that's expected, not an error on
  your part.
- If you see a message saying environmental data "is not published yet," that's a
  one-time administrator setup step that hasn't been done on this deployment — not
  something wrong with your click or your account.

### A note on what this is (and isn't)

A suitability map is a **prediction based on current evidence**, not a guarantee a
species exists at any given coloured spot, and not a replacement for an actual survey.
Treat it as a research/planning aid — e.g. "where might it be worth looking for this
species" or "how might its range shift under future climate conditions" — rather than a
confirmed-presence map.

---

## 15. Species Identification

The **Identification** page (sidebar group: **Cross-Domain Identification**) is a
separate tool from digitisation — instead of extracting a label's text, it asks an AI
model "what species is this a photo of?" from a plain photo (a leaf, a flower, the whole
plant), with no label required.

### Submitting a photo

- **Single photo** — drag/drop or pick one image. It uploads immediately and processing
  starts right away in the background; you don't need to stay on the page.
- **Multiple photos (batch)** — select several at once; each is identified
  independently, and you'll see a status strip showing each one's progress.

While a request is processing, the page updates itself automatically once a result comes
back — no need to refresh. If a request has been stuck in "processing" for a few minutes
with no update, a **Retry** option appears.

### Reading a result

- **Predicted species** and a **confidence score**.
- A **heatmap overlay** on your photo, showing roughly which part of the image the model
  focused on to make its prediction — useful for sanity-checking *why* it predicted what
  it did (e.g. did it actually look at the flower, or focus on a leaf in the background).
- If the photo doesn't look like a recognisable plant at all, the request can come back
  **failed** rather than a low-confidence guess — that's the model declining to answer,
  not an error.

### Correcting a prediction

If the prediction is wrong (or you simply know the correct species), use the species
box to search for and select the right name, then **Save correction**. This records your
correction on this identification request specifically — it does **not** edit any
specimen record in the catalogue (that's a separate action, covered in Section 10).

- **Junior Botanists** can confirm/correct a prediction once; after that, the correction
  is locked for them — they'd need a Senior Botanist to change it further.
- **Senior Botanists** can change a confirmed species at any time.
- **Admin accounts can't reach this page at all** — see the role note in Section 1.

## 16. Identification History

The **History** page (sidebar, same group as Identification) is specifically your
**species identification** history — not digitisation batches. (Digitisation batches
have their own separate page, the **Job** page covered in Section 5 — the two are not
the same list.)

- **Filter pills** (All / Successful / Processing / Failed) with live counts, same idea
  as the Job page's filters.
- Each card shows the photo, predicted (or corrected) species, and status.
- Click a **completed** card to reopen its full result, exactly as you saw it right
  after uploading — including the heatmap and the species-correction box.
- **Retry** appears on your own failed/stuck requests. As with the Job page, **Junior
  Botanists** only see their own identification history here; **Senior Botanists** also
  see shared requests from other users — though note that a shared request's **Retry**
  button never appears, even if it's failed, since it isn't yours to re-run. (Admin
  accounts can't reach this page at all.)

---

## 17. Admin-Only Pages

Everything in this section is only reachable by an **Admin** account — anyone else who
tries these URLs directly is quietly redirected to their ordinary dashboard, not shown
an error. If you're an Admin, clicking the logo/home link takes you to **User
Management** instead of the regular dashboard; **Pipeline Settings** and **WFO Species
Data** are separate links in your sidebar.

### User Management

Your landing page as an Admin. Three stat cards (total users, active sessions in the
last 5 minutes, pending requests), then one combined, searchable table — pending
requests sorted first, everyone else after.

- **Approve** a pending request — fires **immediately, with no confirmation**. The user
  gets an email with a link to set their password (expires in 60 minutes, same as
  Section 1).
- **Decline** a pending request — **does** ask you to confirm first, since it's
  irreversible: the request is deleted outright, not just marked declined.
- **Edit** (on any non-pending row) opens that user's account for editing (below).
- **Add new user** creates an account directly, bypassing the request queue entirely
  (below).

### Creating a user directly

A faster path than waiting for someone to self-register: fill in name, email, and role.
There's no password field — you don't set one. The account is **active immediately**,
and an invite email goes out with a 60-minute link for them to set their own password
(same mechanism as an approval email; if it lapses, they can use "Forgot your
password?" on the login page once their account shows active).

Pick the role carefully — there's no extra confirmation step for granting **Admin**
access here.

### Editing a user

Change their **name**, **role**, or **active/inactive status**. A few real limitations
worth knowing:

- **Email cannot be changed from this page.**
- **No "pending" option** — this page can deactivate an active user, but approving a
  pending request is exclusively the Approve button on User Management.
- **No password-reset or 2FA-disable action here.** If someone's forgotten their
  password, point them to "Forgot your password?" on the login page. If someone's lost
  their 2FA device and has no recovery codes left, there's currently no admin-side way
  to clear their 2FA from this UI — that's a real gap, not something this page can fix
  for them today.
- **Be careful editing your own account here.** Setting your own status to inactive
  logs you out on your very next action (the change itself saves, then you're bounced
  to the login page). Changing your own role away from Admin removes your admin access
  immediately, with no warning and no way back short of another admin re-promoting you.
  There's no confirmation dialog on this form at all, for any change.

### Pipeline Settings

Four on/off switches controlling the digitisation pipeline stages app-wide: **Image
Quality Check**, **Colour Correction**, **Label Text Extraction (OCR)**, and **Plant
Measurements**. Each one flips **immediately** on click — no confirmation, no separate
"save" step.

- Turning a stage off only affects **new** work going forward — a job already past that
  stage keeps running under whatever setting was in effect when it started.
- Turning IQC or Colour Correction off doesn't hide the feature; new uploads simply skip
  straight past that stage automatically (every image auto-accepted, no colour
  correction run). Botanists will see the affected stage's pill marked off on the
  Digitisation page.

### WFO Species Data

Covered conceptually in Section 1 — a small, pre-filtered starter set of species-name
data loads automatically the first time this app is set up, so most Admins will never
need this page day-to-day.

Use it only when you want to load the **full** World Flora Online species backbone
(every genus, not just the one pre-loaded by default): point it at a folder of WFO data
files already present on the server and confirm. This is a **full replace**, not a
merge — it's meant for a deliberate, one-time (or occasional refresh) operation, not
routine use. Progress streams live while it processes; if it ever looks stuck, reload
the page and check the recent-runs list below for the real status.
