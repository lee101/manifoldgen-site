# World Editor prefab curation

Run here with Python 3.11+ and Pillow. This is a local work queue and release
packer. It does **not** submit, pay for, or upload anything. The 5,000 requests
(10 categories × 25 subjects × 4 styles × 5 treatments) are work orders, not
assets or a claim of ownership. Never publish the plan as the editor index.

## Prepare and assign

```sh
umask 077
work=$(mktemp -d)
store="$work/private"
python catalog.py plan --seed 417 > "$work/requests.jsonl"
python catalog.py plan --seed 417 --shards 100 --shard 0 > "$work/team-00.jsonl"
python catalog.py --store "$store" status > "$work/checkpoint.jsonl"
```

Run `python workbench.py /tmp/Prefab-5000.html` to browse seed 417 locally.
The 100 shards match the CLI order. The SimplexGen links prefill the image
prompt only. No jobs are started and the browser is not the review database.

Pin the seed and taxonomy revision across workers. Assign each zero-based
shard once, and keep the private directory on durable storage. Start with a
small pilot from each style. Budget for reference, 3D conversion, failed
attempts, processing and storage before authorizing any paid submissions.
Do not infer cost or permissions from a work order. On resumption reconcile
the checkpoint **and** external job history, including unfinished attempts.
Use the durable public job IDs to resume rather than resubmitting.

**Candidate worker brief:** Work only the assigned IDs. Preserve the id, style,
category and intended subject. Assess silhouette at 96 px. Refine one prompt
at a time for an isolated three-quarter object on white, not a scene or
turntable. Record the final prompt and image job. Reject clipping or baked
ground before passing the selected image to the authorized image-to-3D tool.
Record the conversion job. Remove floating fragments and ground, correct
normals, preserve UV seams, set upright Y and base near y=0. Use a separate
static GLB. Export a WebP thumbnail of the **final model**, not its input
image. Keep source, preview, job records and every rejection reason private.
Do not approve your own results or publish credentials, presigned URLs or logs.

## Ingest and review

```sh
revision=$(python catalog.py --store "$store" ingest jade-village-watchtower \
  --name 'Village Watchtower' --category architecture --style jade \
  --creator "$worker_id" --rights "$verified_distribution_terms" \
  --origin generated --source "$provider_and_model" --prompt "$final_prompt" \
  --image-job "$image_job_id" --model-job "$conversion_job_id" \
  --reference selected.png --glb final.glb --thumb rendered.webp)
python catalog.py --store "$store" status
```

For original authored meshes use `--origin procedural --source 'module:variant@revision'`
and omit prompt/job/reference flags. The store keeps model and preview bytes,
provenance, selected reference digest and per-revision review state. Keep the
reference separately. Ingest is idempotent for identical metadata and bytes.
Change a rejected candidate and ingest a new revision rather than overwriting.
Only one approved revision per ID is permitted in a store. Use a fresh store
to intentionally replace an entire approved collection.

Limits: GLB 2, ≤8,000,000 bytes, static self-contained triangles, ≤100,000
triangles across source meshes, ≤256 nodes, no required extensions. Embedded
JPEG/PNG ≤2048 on either axis and ≤12 Mi pixels combined. Single WebP preview
64–512 px on each axis, ≤128,000 bytes, no XMP/EXIF. Prefer 192 px. These are
preflight checks, not a full glTF validator or a security sandbox. Use trusted
inputs, validate geometry independently, and inspect metadata before release.

**Independent reviewer brief:** Inspect the exact revision in a clean renderer
front/back/above, at gameplay scale and thumbnail size, next to other approved
assets. Test placement on a slope and near a wall. Check base, clipping,
unwanted text, duplicates, style, texture seams, draw cost, embedded metadata,
source permissions and redistribution rights. Confirm that the thumbnail is a
faithful render. Record findings. Reject failures with a concrete repair request.
Agent completion, self-review and passing technical checks are not approvals.
Reviewer names are audit labels, not authentication: restrict store writes.

```sh
python catalog.py --store "$store" review jade-village-watchtower "$revision" \
  --reviewer "$independent_reviewer" --approve --notes "$observations"
# Use --reject instead for failed candidates.
python catalog.py --store "$store" stage "$work/release-001"
python -m unittest -v
```

## R2 release contract

Staging requires a new directory and at least one approved record. It checks
the approved bytes again, rejects duplicate meshes and writes only a public
array in `index.json`, `models/<sha256>.glb`, and `thumbs/<sha256>.webp`.
Index fields: id, name, category, style, sha256 (model), bytes (model), glb
and thumb (relative paths). SQLite, prompts, reviewer notes and job metadata
must stay outside the public prefix. Only allow assets that can be distributed
with these fields; add any required attribution before publishing.

For an authorized deployment use a new versioned R2 prefix. Upload models
(`model/gltf-binary`) and previews (`image/webp`) first with immutable
cache headers, verify digests and authorized editor-origin CORS, then upload
the index (`application/json`) last. Check public bytes and an editor
round-trip before changing the active catalog URL. Keep the previous release
for rollback. Never sync the parent work directory or delete unrelated objects.
