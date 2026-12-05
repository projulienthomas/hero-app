#!/usr/bin/env node
// Imports the shared movement library (movements with owner_id null) and its images, from three sources,
// each pinned so a re-run gives the same result:
// * free-exercise-db (https://github.com/yuhonas/free-exercise-db, Unlicense, one commit): the movements,
//   their text and taxonomy, and photos whose origin the repository does not document.
// * open-exercise-illustrations (https://github.com/hitmanrepo/open-exercise-illustrations, CC0, one
//   commit): AI-generated illustrations, not reviewed by a professional. scripts/movement-visuals.json
//   maps each of its exercises to a library movement (its illustrations replace the photos), to a new
//   library movement, or skips it with a reason.
// * Wikimedia Commons (CC BY-SA 4.0): two images, checked against their SHA-256, each a new movement
//   credited to its author. They are uploaded unchanged.
// Each movement records where its images come from (image_source, image_author, image_source_url; the
// sources and their licenses are rows of movement_image_sources), which the app shows with the images.
//
// free-exercise-db: stretching and cardio entries are skipped (the app logs loaded sets). Names come from
// the source (English) unless scripts/movement-library-overrides.json gives a French one, merged field by
// field (name, aliases, measure…); a translated movement keeps its English name as an alias. The source id
// is kept as library_key, and instructions and category are copied. The new movements have the keys
// `oei:<id>` and `commons:<name>`, and no instructions (their sources have none).
//
// Images are copied to the public `movement-images` bucket (`<source id>/0.jpg`,
// `open-exercise-illustrations/<id>/start.webp`, `wikimedia-commons/<file>`) instead of hot-linking
// GitHub, which is not an image CDN and could move. image_paths holds the object paths, in playback order.
// The illustrations are uploaded as published (WebP; the bucket accepts it). Each movement's first image
// also gets a 160 px WebP thumbnail at thumbs/<path without extension>.webp: cropped for the photos,
// fitted on the image's own background for the illustrations and the Commons images, so nothing is cut.
//
// Safe to re-run: movements are upserted on library_key, and a movement's images are only uploaded when
// its image_paths are not already the expected ones (--refresh-images re-uploads them all). The photos an
// illustration replaced are deleted from the bucket (and again on every run, which is a no-op once done).
// Movements removed upstream are left in place: programs and logs may point to them.
//
// Usage (local):
//   SUPABASE_SERVICE_ROLE_KEY=$(supabase status -o json | jq -r .SERVICE_ROLE_KEY) \
//     node scripts/import-movement-library.js [--dry-run] [--refresh-images] [--thumbnails]
// --check-overrides only validates scripts/movement-library-overrides.json and scripts/movement-visuals.json
// against the pinned sources (CI). --thumbnails rebuilds the thumbnails from the bucket without touching
// the rows. The target defaults to the local stack; another one is named with --url=https://… and needs
// --yes. Neither the root .env nor SUPABASE_URL is read, so the import never targets prod by accident.

const { createHash } = require("node:crypto");
const { createClient } = require("@supabase/supabase-js");
const sharp = require("sharp");

const SOURCE_COMMIT = "f00c92c7dcf1216a928a52c3706c7ce8e2f71ed5";
const SOURCE_BASE = `https://raw.githubusercontent.com/yuhonas/free-exercise-db/${SOURCE_COMMIT}`;
const SOURCE_REPO_TREE = `https://github.com/yuhonas/free-exercise-db/tree/${SOURCE_COMMIT}`;
const ILLUSTRATIONS_COMMIT = "2786aefa4b36a08faeca8114e0d1eb0af3ef6732";
const ILLUSTRATIONS_REPO = "https://github.com/hitmanrepo/open-exercise-illustrations";
const ILLUSTRATIONS_BASE = `https://raw.githubusercontent.com/hitmanrepo/open-exercise-illustrations/${ILLUSTRATIONS_COMMIT}`;
// Ids of movement_image_sources rows (migration 20261205160000_movement_image_sources)
const PHOTOS = "free-exercise-db";
const ILLUSTRATIONS = "open-exercise-illustrations";
const COMMONS = "wikimedia-commons";
// Wikimedia asks automated clients for a descriptive User-Agent; a generic one names no person
const USER_AGENT = "hero-app-movement-library-import/1.0";
const BUCKET = "movement-images";
const SKIPPED_CATEGORIES = new Set(["stretching", "cardio"]);
const UPLOAD_CONCURRENCY = 8;
// Thumbnail of the first image, for lists: square, WebP, a few KB (apps/mobile derives its path the same
// way, see thumbnailPath in lib/movement-library.ts)
const THUMB_SIZE = 160;
const thumbnailPath = (imagePath) => `thumbs/${imagePath.replace(/\.[a-z]+$/i, "")}.webp`;
const BATCH_SIZE = 200;
const CONTENT_TYPES = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };

const isLocalHost = (url) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
const sameArray = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

function parseArgs(argv) {
  const args = { dryRun: false, yes: false, refreshImages: false, thumbnails: false, url: "http://127.0.0.1:54321" };
  for (const a of argv) {
    if (a === "--dry-run") args.dryRun = true;
    else if (a === "--thumbnails") args.thumbnails = true;
    else if (a === "--check-overrides") args.checkOverrides = true;
    else if (a === "--yes") args.yes = true;
    else if (a === "--refresh-images") args.refreshImages = true;
    else if (a.startsWith("--url=")) args.url = a.slice("--url=".length);
    else throw new Error(`Unknown option ${a}`);
  }
  return args;
}

// Hand-written fixes (French names, aliases, timed movements), keyed by source id
const OVERRIDES = require("./movement-library-overrides.json");
const OVERRIDE_FIELDS = new Set(["name", "aliases", "measure", "instructions", "equipment", "load_type"]);
// What each illustration becomes, and the Commons images
const VISUALS = require("./movement-visuals.json");
const NEW_FIELDS = new Set(["name", "aliases", "measure", "load_type", "frames"]);
const LOAD_TYPES = new Set(["external", "bodyweight_plus", "assisted", "none"]);
const MEASURES = new Set(["reps", "duration"]);

// One alias per spelling, whatever the case, and never the name itself
function cleanAliases(name, aliases) {
  const seen = new Set([name.toLowerCase()]);
  return aliases
    .map((alias) => alias.trim())
    .filter((alias) => {
      const key = alias.toLowerCase();
      if (!alias || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

// A source exercise → a library movement row, with its override merged field by field
function toMovement(exercise) {
  const sourceName = exercise.name.trim();
  const movement = {
    library_key: exercise.id,
    owner_id: null,
    name: sourceName,
    equipment: exercise.equipment ?? null,
    // Body-only movements are logged as bodyweight, plus any added load
    load_type: exercise.equipment === "body only" ? "bodyweight_plus" : "external",
    measure: "reps",
    // Every row has the same columns, so a batch upsert never resets one to its default
    unilateral: false,
    primary_muscles: exercise.primaryMuscles ?? [],
    secondary_muscles: exercise.secondaryMuscles ?? [],
    instructions: (exercise.instructions ?? []).map((step) => step.trim()).filter(Boolean),
    category: exercise.category ?? null,
    aliases: [],
    image_paths: exercise.images ?? [],
    image_source: exercise.images?.length ? PHOTOS : null,
    image_author: null,
    image_source_url: exercise.images?.length ? `${SOURCE_REPO_TREE}/exercises/${exercise.id}` : null,
  };
  const override = OVERRIDES[exercise.id];
  if (!override) return movement;
  for (const [field, value] of Object.entries(override)) {
    if (!OVERRIDE_FIELDS.has(field)) throw new Error(`Override ${exercise.id}: unknown field ${field}`);
    const clean = typeof value === "string" ? value.trim() : Array.isArray(value) ? value.map((v) => v.trim()) : value;
    // Empty values never erase the source
    if (clean === null || clean === "" || (Array.isArray(clean) && clean.length === 0)) continue;
    if (field === "measure" && !MEASURES.has(clean)) {
      throw new Error(`Override ${exercise.id}: measure must be reps or duration`);
    }
    movement[field] = clean;
  }
  // A new equipment changes how the load is counted, unless the override says it
  if (override.equipment && !override.load_type) {
    movement.load_type = movement.equipment === "body only" ? "bodyweight_plus" : "external";
  }
  // A translated movement stays findable by its source name
  if (movement.name.toLowerCase() !== sourceName.toLowerCase()) {
    movement.aliases = [sourceName, ...movement.aliases];
  }
  movement.aliases = cleanAliases(movement.name, movement.aliases);
  return movement;
}

// Illustrations: the source's muscle and equipment keys → the library's (free-exercise-db) values
const ILLUSTRATION_MUSCLES = {
  chest: "chest",
  shoulders: "shoulders",
  triceps: "triceps",
  biceps: "biceps",
  forearms: "forearms",
  lats: "lats",
  back: "middle back",
  traps: "traps",
  lower_back: "lower back",
  core: "abdominals",
  obliques: "abdominals",
  glutes: "glutes",
  quads: "quadriceps",
  hamstrings: "hamstrings",
  calves: "calves",
  neck: "neck",
  adductors: "adductors",
};
// First match wins; equipment that only supports the body (bar, bench, wall…) counts as body only
const ILLUSTRATION_EQUIPMENT = [
  ["barbell", "barbell"],
  ["trap-bar", "barbell"],
  ["landmine", "barbell"],
  ["ez-bar", "e-z curl bar"],
  ["dumbbell", "dumbbell"],
  ["kettlebell", "kettlebells"],
  ["cable", "cable"],
  ["smith-machine", "machine"],
  ["machine", "machine"],
  ["band", "bands"],
  ["mini-band", "bands"],
  ["medicine-ball", "medicine ball"],
  ["stability-ball", "exercise ball"],
  ["plate", "other"],
];

const illustrationMuscles = (keys) => [...new Set((keys ?? []).map((k) => ILLUSTRATION_MUSCLES[k]).filter(Boolean))];

const illustrationPaths = (exercise, frames) =>
  frames.map((frame) => `${ILLUSTRATIONS}/${exercise.id}/${frame}.webp`);

// An illustrated exercise without equivalent → a new library movement
function illustrationToMovement(exercise, spec) {
  const equipment = ILLUSTRATION_EQUIPMENT.find(([key]) => exercise.equipment.includes(key))?.[1] ?? "body only";
  const name = spec.name.trim();
  const primary = illustrationMuscles(exercise.muscles.primary);
  return {
    library_key: `oei:${exercise.id}`,
    owner_id: null,
    name,
    equipment,
    load_type: spec.load_type ?? (equipment === "body only" ? "bodyweight_plus" : "external"),
    measure: spec.measure ?? "reps",
    unilateral: exercise.unilateral,
    primary_muscles: primary,
    secondary_muscles: illustrationMuscles([...exercise.muscles.secondary, ...(exercise.muscles.alsoTargets ?? [])]).filter(
      (m) => !primary.includes(m),
    ),
    instructions: [],
    category: ["compound", "isolation"].includes(exercise.category) ? "strength" : null,
    aliases: cleanAliases(name, [exercise.name, ...exercise.aliases, ...(spec.aliases ?? [])]),
    image_paths: illustrationPaths(exercise, spec.frames ?? exercise.frames),
    image_source: ILLUSTRATIONS,
    image_author: null,
    image_source_url: `${ILLUSTRATIONS_REPO}/tree/${ILLUSTRATIONS_COMMIT}/images/${exercise.id}`,
  };
}

function commonsToMovement(key, entry) {
  const m = entry.movement;
  return {
    library_key: key,
    owner_id: null,
    name: m.name,
    equipment: m.equipment,
    load_type: m.load_type,
    measure: m.measure,
    unilateral: false,
    primary_muscles: m.primary_muscles,
    secondary_muscles: m.secondary_muscles,
    instructions: [],
    category: null,
    aliases: cleanAliases(m.name, m.aliases),
    image_paths: [`${COMMONS}/${entry.file}`],
    image_source: COMMONS,
    image_author: entry.author,
    image_source_url: entry.page,
  };
}

// Overrides must point at kept source exercises: a typo would silently do nothing
function checkOverrides(exercises) {
  const kept = new Set(exercises.filter((e) => !SKIPPED_CATEGORIES.has(e.category)).map((e) => e.id));
  const unknown = Object.keys(OVERRIDES).filter((id) => !id.startsWith("_") && !kept.has(id));
  if (unknown.length > 0) throw new Error(`Overrides for unknown or skipped exercises: ${unknown.join(", ")}`);
}

// Every illustrated exercise has exactly one valid entry; a library movement gets at most one of them
function checkVisuals(exercises, illustrated) {
  const kept = new Set(exercises.filter((e) => !SKIPPED_CATEGORIES.has(e.category)).map((e) => e.id));
  const byId = new Map(illustrated.map((e) => [e.id, e]));
  const entries = VISUALS.illustrations;
  const problems = [];
  for (const id of byId.keys()) if (!entries[id]) problems.push(`${id}: no entry`);
  const targets = new Set();
  for (const [id, entry] of Object.entries(entries)) {
    const exercise = byId.get(id);
    if (!exercise) {
      problems.push(`${id}: not in the pinned illustrations`);
      continue;
    }
    const kinds = ["library_key", "new", "skip"].filter((k) => k in entry);
    if (kinds.length !== 1 || Object.keys(entry).length !== 1) {
      problems.push(`${id}: exactly one of library_key, new or skip`);
      continue;
    }
    if (entry.library_key) {
      if (!kept.has(entry.library_key)) problems.push(`${id}: unknown library_key ${entry.library_key}`);
      if (targets.has(entry.library_key)) problems.push(`${id}: ${entry.library_key} already has illustrations`);
      targets.add(entry.library_key);
    } else if (entry.new) {
      const spec = entry.new;
      for (const field of Object.keys(spec)) if (!NEW_FIELDS.has(field)) problems.push(`${id}: unknown field ${field}`);
      if (typeof spec.name !== "string" || !spec.name.trim()) problems.push(`${id}: a new movement needs a name`);
      if (spec.measure && !MEASURES.has(spec.measure)) problems.push(`${id}: measure must be reps or duration`);
      if (spec.load_type && !LOAD_TYPES.has(spec.load_type)) problems.push(`${id}: unknown load_type`);
      if (spec.frames && (spec.frames.length === 0 || spec.frames.some((f) => !exercise.frames.includes(f)))) {
        problems.push(`${id}: frames must be some of ${exercise.frames.join(", ")}`);
      }
    } else if (typeof entry.skip !== "string" || !entry.skip.trim()) {
      problems.push(`${id}: a skip needs a reason`);
    }
  }
  for (const [key, entry] of Object.entries(VISUALS.commons)) {
    if (!key.startsWith("commons:")) problems.push(`${key}: Commons keys start with commons:`);
    if (!/^[0-9a-f]{64}$/.test(entry.sha256 ?? "")) problems.push(`${key}: sha256 missing`);
    if (!entry.author || !entry.page || !entry.url || !entry.file) problems.push(`${key}: file, url, page and author`);
  }
  if (problems.length > 0) throw new Error(`scripts/movement-visuals.json:\n  ${problems.join("\n  ")}`);
}

async function fetchOk(url) {
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!res.ok) throw new Error(`GET ${url}: ${res.status}`);
  return res;
}

async function loadSources() {
  const [exercises, illustrations] = await Promise.all([
    fetchOk(`${SOURCE_BASE}/dist/exercises.json`).then((r) => r.json()),
    fetchOk(`${ILLUSTRATIONS_BASE}/exercises.json`).then((r) => r.json()),
  ]);
  if (illustrations.license !== "CC0-1.0") throw new Error(`Illustrations license is ${illustrations.license}`);
  checkOverrides(exercises);
  checkVisuals(exercises, illustrations.exercises);
  return { exercises, illustrated: illustrations.exercises };
}

// The whole library, with where each image comes from (url, and sha256 for the pinned Commons files),
// and the free-exercise-db photos the illustrations replace
function buildLibrary(exercises, illustrated) {
  const byKey = new Map();
  const origin = new Map();
  for (const exercise of exercises.filter((e) => !SKIPPED_CATEGORIES.has(e.category))) {
    const movement = toMovement(exercise);
    byKey.set(movement.library_key, movement);
    for (const path of movement.image_paths) origin.set(path, { url: `${SOURCE_BASE}/exercises/${path}` });
  }
  const replacedPhotos = [];
  const counts = { replaced: 0, added: 0, skipped: 0 };
  for (const exercise of illustrated) {
    const entry = VISUALS.illustrations[exercise.id];
    if (entry.skip) {
      counts.skipped++;
      continue;
    }
    let movement;
    if (entry.library_key) {
      movement = byKey.get(entry.library_key);
      if (movement.image_paths[0]) {
        replacedPhotos.push(...movement.image_paths, thumbnailPath(movement.image_paths[0]));
      }
      movement.image_paths = illustrationPaths(exercise, exercise.frames);
      movement.image_source = ILLUSTRATIONS;
      movement.image_author = null;
      movement.image_source_url = `${ILLUSTRATIONS_REPO}/tree/${ILLUSTRATIONS_COMMIT}/images/${exercise.id}`;
      counts.replaced++;
    } else {
      movement = illustrationToMovement(exercise, entry.new);
      byKey.set(movement.library_key, movement);
      counts.added++;
    }
    for (const [i, path] of movement.image_paths.entries()) {
      const frame = path.slice(path.lastIndexOf("/") + 1, -".webp".length);
      origin.set(path, { url: `${ILLUSTRATIONS_BASE}/${exercise.images[frame]}` });
      if (i === 0) origin.get(path).fit = "contain";
    }
  }
  for (const [key, entry] of Object.entries(VISUALS.commons)) {
    const movement = commonsToMovement(key, entry);
    byKey.set(key, movement);
    origin.set(movement.image_paths[0], { url: entry.url, sha256: entry.sha256, fit: "contain" });
    counts.added++;
  }
  const movements = [...byKey.values()];
  counts.photos = movements.filter((m) => m.image_source === PHOTOS).length;
  return { movements, origin, replacedPhotos, counts };
}

async function existingLibrary(supabase) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("movements")
      .select("library_key, image_paths, image_source")
      .not("library_key", "is", null)
      .range(from, from + 999);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000) break;
  }
  return new Map(rows.map((r) => [r.library_key, r]));
}

async function upload(supabase, path, body, contentType) {
  const { error } = await supabase.storage.from(BUCKET).upload(path, body, {
    contentType,
    // Paths are tied to the pinned sources: the files never change
    cacheControl: "31536000",
    upsert: true,
  });
  if (error) throw new Error(`Upload ${path}: ${error.message}`);
}

// Photos are cropped to a square (they fill the frame); illustrations and drawings are fitted whole on
// their own background, read from the top-left pixel
async function uploadThumbnail(supabase, imagePath, image, fit) {
  let resize = { fit: "cover", position: "attention" };
  if (fit === "contain") {
    const { data } = await sharp(image).extract({ left: 0, top: 0, width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true });
    resize = { fit: "contain", background: { r: data[0], g: data[1], b: data[2] } };
  }
  const thumb = await sharp(image)
    .resize(THUMB_SIZE, THUMB_SIZE, resize)
    .flatten({ background: resize.background ?? "#ffffff" })
    .webp({ quality: 70 })
    .toBuffer();
  await upload(supabase, thumbnailPath(imagePath), thumb, "image/webp");
}

async function uploadImages(supabase, movement, origin) {
  for (const [i, path] of movement.image_paths.entries()) {
    const source = origin.get(path);
    const body = Buffer.from(await (await fetchOk(source.url)).arrayBuffer());
    if (source.sha256 && createHash("sha256").update(body).digest("hex") !== source.sha256) {
      throw new Error(`${source.url} changed since it was pinned: check its license and author again`);
    }
    await upload(supabase, path, body, CONTENT_TYPES[path.split(".").pop().toLowerCase()]);
    if (i === 0) await uploadThumbnail(supabase, path, body, source.fit);
  }
}

// The free-exercise-db photos an illustration replaced, with their thumbnails. Removing a missing object is
// a no-op, so this runs every time and also finishes a run that stopped halfway.
async function deleteReplacedPhotos(supabase, paths) {
  let removed = 0;
  for (let i = 0; i < paths.length; i += 100) {
    const { data, error } = await supabase.storage.from(BUCKET).remove(paths.slice(i, i + 100));
    if (error) throw new Error(`Remove: ${error.message}`);
    removed += data.length;
  }
  return removed;
}

// --thumbnails: (re)builds the thumbnails of the movements already imported, from their images in the
// bucket. A missing image is reported, not fatal.
async function rebuildThumbnails(supabase, existing) {
  let done = 0;
  const missing = [];
  const firsts = [...existing.values()].filter((row) => row.image_paths[0]);
  await eachLimit(firsts, UPLOAD_CONCURRENCY, async (row) => {
    const path = row.image_paths[0];
    const { data, error } = await supabase.storage.from(BUCKET).download(path);
    if (error) {
      missing.push(path);
      return;
    }
    const fit = row.image_source === PHOTOS ? "cover" : "contain";
    await uploadThumbnail(supabase, path, Buffer.from(await data.arrayBuffer()), fit);
    if (++done % 100 === 0) console.log(`  thumbnails: ${done}`);
  });
  if (missing.length > 0) console.warn(`  ${missing.length} images missing: ${missing.slice(0, 5).join(", ")}…`);
  return done;
}

// Runs fn over items, `limit` at a time
async function eachLimit(items, limit, fn) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await fn(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

function printSummary(counts, extra) {
  console.log(
    `Library: ${counts.replaced} movements switched to CC0 illustrations, ${counts.added} added ` +
      `(${counts.added - Object.keys(VISUALS.commons).length} illustrated, ${Object.keys(VISUALS.commons).length} from Commons), ` +
      `${counts.photos} kept with free-exercise-db photos; ${counts.skipped} illustrations skipped` +
      (extra ? `; ${extra}` : ""),
  );
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  // --check-overrides: only checks the data files against the pinned sources (no target needed, for CI)
  if (args.checkOverrides) {
    const { exercises, illustrated } = await loadSources();
    const { counts } = buildLibrary(exercises, illustrated);
    console.log(`Overrides OK: ${Object.keys(OVERRIDES).filter((k) => !k.startsWith("_")).length} entries`);
    printSummary(counts);
    return;
  }
  const url = args.url;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY is required");
  if (!isLocalHost(url) && !args.yes) throw new Error(`${url} is not local: pass --yes to import there`);

  const supabase = createClient(url, key, { auth: { persistSession: false } });

  const { exercises, illustrated } = await loadSources();
  const { movements, origin, replacedPhotos, counts } = buildLibrary(exercises, illustrated);
  const existing = await existingLibrary(supabase);
  const needImages = movements.filter(
    (m) => args.refreshImages || !sameArray(existing.get(m.library_key)?.image_paths ?? [], m.image_paths),
  );
  const created = movements.filter((m) => !existing.has(m.library_key)).length;

  console.log(
    `${exercises.length} free-exercise-db exercises and ${illustrated.length} illustrations: ${movements.length} ` +
      `library movements, ${created} new, ${movements.length - created} to update, ${needImages.length} needing images`,
  );
  printSummary(counts);
  if (args.dryRun) return;

  // Thumbnails only: the rows are not touched
  if (args.thumbnails) {
    console.log(`Done: ${await rebuildThumbnails(supabase, existing)} thumbnails rebuilt`);
    return;
  }

  // Images first: a row only records image paths once they are uploaded
  let uploaded = 0;
  await eachLimit(needImages, UPLOAD_CONCURRENCY, async (m) => {
    await uploadImages(supabase, m, origin);
    if (++uploaded % 100 === 0) console.log(`  images: ${uploaded}/${needImages.length} movements`);
  });

  for (let i = 0; i < movements.length; i += BATCH_SIZE) {
    const { error } = await supabase
      .from("movements")
      .upsert(movements.slice(i, i + BATCH_SIZE), { onConflict: "library_key" });
    if (error) throw error;
  }

  // Once no row points at them any more
  const removed = await deleteReplacedPhotos(supabase, replacedPhotos);

  const { count, error } = await supabase
    .from("movements")
    .select("id", { count: "exact", head: true })
    .not("library_key", "is", null);
  if (error) throw error;
  console.log(`Done: ${count} library movements, images uploaded for ${uploaded}, ${removed} replaced photo files deleted`);
  printSummary(counts);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
