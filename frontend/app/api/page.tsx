import Link from 'next/link';
import { ArrowLeft, Bot, Check, Clock3, Code2, KeyRound, Sparkles, Terminal, WalletCards } from 'lucide-react';
import { CopyMarkdownButton } from './copy-markdown-button';
import { PricingTable } from './pricing-table';
import { MOTION_TOOLS, PRODUCTION_TOOLS } from '@/lib/production-tools';

export const metadata = {
  title: 'API Documentation',
  description: 'Build image, native video, music, and AI voice generation into your product with the ManifoldGen API.',
  alternates: { canonical: '/api' },
  openGraph: {
    title: 'API Documentation | ManifoldGen',
    description: 'Build image, native video, music, and AI voice generation into your product with one API and prepaid balance.',
    url: '/api',
    images: [{ url: '/brand/manifoldgen-og.webp', width: 1200, height: 630, alt: 'ManifoldGen API documentation' }],
  },
};

const createVideo = `curl https://manifoldgen.com/api/service \\
  -X POST \\
  -H "Authorization: Bearer $MANIFOLDGEN_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "service": "video",
    "prompt": "A glass greenhouse at night, rain on the roof",
    "aspect_ratio": "16:9",
    "size": "native",
    "duration": 5,
    "num_steps": 20,
    "include_audio": true,
    "output_format": "webm-av1"
  }'`;

const queuedResponse = `{
  "result": {
    "job_id": "8a17…",
    "status": "queued",
    "status_url": "/api/video-jobs/8a17…"
  },
  "estimated_credits": 101,
  "estimated_cost_usd": 1.01
}`;

const pollJob = `curl https://manifoldgen.com/api/video-jobs/8a17… \\
  -H "Authorization: Bearer $MANIFOLDGEN_API_KEY"`;

const createImage = `curl https://manifoldgen.com/api/service \\
  -X POST \\
  -H "Authorization: Bearer $MANIFOLDGEN_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "service": "image",
    "prompt": "Editorial portrait, hard side light",
    "width": 1024,
    "height": 1024,
    "num_steps": 12
  }'`;

const createAnima = `curl https://manifoldgen.com/api/service \\
  -X POST \\
  -H "Authorization: Bearer $MANIFOLDGEN_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "service": "anima",
    "prompt": "An adult celestial cartographer, midnight-blue hair, brass astrolabe",
    "negative_prompt": "text, watermark, low detail",
    "width": 768,
    "height": 1024,
    "num_steps": 28,
    "guidance": 4,
    "seed": 18467291
  }'`;

const createAudio = `curl https://manifoldgen.com/api/service \\
  -X POST \\
  -H "Authorization: Bearer $MANIFOLDGEN_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "service": "audio",
    "kind": "music",
    "prompt": "Warm modular synths, restrained drums, hopeful sunrise",
    "duration": 30
  }'`;

const createMusic = `curl https://manifoldgen.com/api/service \\
  -X POST \\
  -H "Authorization: Bearer $MANIFOLDGEN_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"service":"music","prompt":"Slow cinematic strings at dawn","lyrics":"[Verse]\\nNeon rain over the harbour","duration":45,"service_tier":"standard"}'`;

const createSFX = `curl https://manifoldgen.com/api/service \\
  -X POST \\
  -H "Authorization: Bearer $MANIFOLDGEN_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"service":"sfx","prompt":"Heavy wooden door closing in a stone hall","duration":5}'`;

const sfxQueuedResponse = `{
  "service": "sfx",
  "result": {
    "job_id": "video_71c9…",
    "status": "queued",
    "status_url": "/api/audio-jobs/video_71c9…"
  },
  "estimated_credits": 51,
  "estimated_cost_usd": 0.51
}`;

const audioResponse = `{
  "service": "audio",
  "audio_id": "9c41…",
  "audio_url": "https://…/track.wav",
  "kind": "music",
  "duration_seconds": 30,
  "indexed": true,
  "credits_used": 80,
  "cost_usd": 0.80
}`;

const searchAudio = `curl --get https://manifoldgen.com/api/audio/search \\
  --data-urlencode "q=hopeful modular sunrise" \\
  --data-urlencode "kind=music" \\
  --data-urlencode "top_k=20"`;

const createVoice = `curl https://manifoldgen.com/api/voice/generate \
  -X POST \
  -H "Authorization: Bearer $MANIFOLDGEN_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "seed-speech",
    "text": "The future sounds closer than you think.",
    "voice": "stokie_en",
    "voice_details": "Warm, confident, cinematic delivery",
    "mood": "happy",
    "batch_size": 1,
    "speed": 1,
    "pitch": 0,
    "volume": 1,
    "output_format": "mp3",
    "sample_rate": 24000
  }'`;

const cliSetup = `npm i -g manifoldgen-cli
mg auth login
npx skills add manifoldgen/skills`;

const cliExamples = `mg services
mg generate video --prompt "rain on a glass roof" --duration 5 --wait --out clips
mg generate vectorize --image logo.png --wait --out vector
mg job <job_id> --wait --json`;

const mcpSetup = `claude mcp add --transport http manifoldgen https://manifoldgen.com/api/mcp \\
  --header "Authorization: Bearer $MANIFOLDGEN_API_KEY"`;

const llmMarkdown = `# ManifoldGen API integration

Use \`Authorization: Bearer $MANIFOLDGEN_API_KEY\` (or \`X-API-Key\`) on every protected request. Never expose the key in browser code.

## Scoped keys
Keys can be limited to scopes (generate:image, generate:video, generate:audio, generate:tools, train:lora, gallery:read, jobs:read, jobs:write, credits:read, account:write, mcp) and expire. \`GET /api/keys/scopes\` lists them; \`GET /api/keys/me\` describes the calling key. A key with \`keys:manage\` can \`GET /api/keys\`, \`POST /api/keys\` {name, scopes, expires_in_days?}, \`POST /api/keys/{id}/rotate\` {grace_seconds?} and \`DELETE /api/keys/{id}\`; secrets are returned once. 403 insufficient_scope responses carry error.required_scope and a WWW-Authenticate header. Details: https://geo.manifoldgen.com/blog/api-keys-scopes-rotation.md

## CLI and agents
\`npm i -g manifoldgen-cli\`, \`mg auth login\` (browser approval; \`--no-browser\` for remote shells), then \`mg generate <service> --prompt ... [--image file|url] [--param k=v] --wait --out dir --json\`. Check cost with \`mg pricing <service>\` or \`--dry-run\`. Agent skills: \`npx skills add manifoldgen/skills\`. MCP: \`https://manifoldgen.com/api/mcp\` with the same bearer key; \`mg mcp config\` prints Claude Code, Codex and Cursor snippets.

## Generate video
POST \`https://manifoldgen.com/api/service\` with JSON: \`{"service":"video","prompt":"...","aspect_ratio":"16:9","size":"native","duration":5,"num_steps":20,"include_audio":true,"output_format":"webm-av1"}\`. This returns HTTP 202 with \`result.job_id\` and \`result.status_url\`. Poll \`GET https://manifoldgen.com/api/video-jobs/{job_id}\` every 2–5 seconds until \`status\` is \`completed\`.

## Generate images
POST \`/api/service\` with \`{"service":"image","prompt":"...","width":1024,"height":1024,"num_steps":12,"n":1}\`. Image generation returns synchronously. Use \`n\` for batches.

For anime-native character art, first check \`GET /api/anima/status\`, then POST \`{"service":"anima","prompt":"an adult ...","width":768,"height":1024,"num_steps":28,"guidance":4,"seed":18467291}\`. Anima is one asynchronous image per request at a fixed $0.04; poll the returned \`result.status_url\`. The route remains unavailable until ManifoldGen's commercial model license is active.

## Image utilities
POST \`/api/service\` with \`{"service":"smart-resize","image_url":"https://...png","target_sizes":["1024x1024","1080x1920"],"prompt":"keep the label legible"}\`. Dimensions are 64-2048 px per side, up to six sizes, one image per size. Price is $0.06 per request + $0.18 per size, with PNG outputs in \`result.data[].url\` and durable copies in \`saved_image_urls\` when storage succeeds. AI may change details or text.

For transparent PNG cutouts, use \`{"service":"remove-background","image_url":"https://...png"}\` ($0.03 per image). Both return synchronously and refund backend failures. Upload sources with \`GET /api/uploads/presign?filename=source.png&content_type=image/png\` and PUT the image to the returned upload URL.

## Generate audio
Use \`{"service":"music","prompt":"...","duration":30,"service_tier":"standard"}\` for the Manifold Music Generator, or \`{"service":"sfx","prompt":"...","duration":5}\` for a sound-effect job. Music tiers are \`standard\` (1x), \`fast\` (1.5x, higher burst capacity), and \`xfast\` (2x, isolated priority queue); model and audio quality are unchanged. Both services return a job to poll at \`GET /api/audio-jobs/{job_id}\`. Music accepts optional \`lyrics\` with section tags and 30–300 seconds; lyrics without tags are structured into verses and choruses automatically so the model sings all of them; SFX accepts 4–45 seconds. Completed assets include a durable \`audio_url\` and \`audio_id\` and are searchable with \`GET /api/audio/search?q=...&kind=music|sfx&top_k=20\`.

## Lofi loop video
POST \`/api/service\` with \`{"service":"lofi_loop","prompt":"slow rainy jazz guitar loop","character_prompt":"a pianist in an oversized knit sweater","scene_prompt":"a small apartment window at night, neon rain bokeh","visualizer":"bars","preset":"rain-window","palette":"neon","motion":"rain-window","size":"1280x704","duration":60,"seed":831001,"loop_seconds":0,"loop_start":0,"seam_seconds":1.5}\`. RA2 draws the cover from \`character_prompt\` and \`scene_prompt\`, the frame drifts on a periodic parallax path, the audio visualizer is composited over it, and the soundtrack is crossfaded onto its own head so the file loops without a click. Supply \`audio_url\` (https) to loop an existing track instead of generating one. Poll \`GET /api/video-jobs/{job_id}\` for \`result.video_url\`, \`result.cover_url\`, and the measured \`result.loop_mean_abs_diff\`. Discover looks at \`GET /api/lofi-loop/spec\`.

## 360 orbit video
POST \`/api/service\` with \`{"service":"orbit_video","image_url":"https://...png"}\` (optional \`prompt\`, default is the LoRA's recommended frozen-time orbit prompt; \`num_steps\` 8-40, default 28; \`seed\`). MiniMax H3 FL2VA with the MiniMax-H3-360-Orbit-LoRA at strength 1.0 uses the photo as both the first and the last frame, so the 3 second 768 px clip orbits the camera 360 degrees around a frozen scene and ends on the exact frame it started from. Fixed price of $0.50 confirmed before dispatch; poll the returned \`status_url\` for \`video_url\`.

## Character swap music video
Optionally redraw the first frame first with \`{"service":"image-edit","image_url":"https://...png","prompt":"recreate this frame with the characters swapped ...","width":1536,"height":1024,"n":1}\`, then POST \`/api/service\` with \`{"service":"character_swap_video","video_url":"https://...mp4","image_url":"https://...png","prompt":"Image 1 is the exact target look: Elon Musk on the left ... Video 1 is the motion reference; from the very first frame show only the characters of Image 1 ...","resolution":"768P","include_audio":false}\`. Name the new characters and the background explicitly in \`prompt\`; H3 follows the motion of Video 1 far more reliably when the prompt says who replaces whom. The 5–60 s source is split into ≤4 s segments; each becomes an exactly matching 5 s MiniMax H3 reference clip with a lead-in from the preceding footage, rendered in order so every clip continues from the previous clip's last frame, checked by a vision model and regenerated up to twice if the original performers leak through (\`result.clip_retries\`; retries are not billed), then joined with short crossfades under the untouched original soundtrack as a 1280x720 24 fps H.264/AAC MP4. Cuts are detected first and reproduced as hard cuts; with \`max_quality\` true (experimental, off by default) every shot after the first gets its own redrawn reference frame (GPT Image 2 edits the shot's opening frame with your swapped frame as the identity reference, and \`character_prompt\` is appended to that edit prompt), so close-ups and angles follow each cut at the risk of the set drifting between shots. Set \`include_audio\` to true to also hand H3 the segment's audio as a reference. Pricing is $0.20 per second of source video at 768P and $0.36 at 2K (an upscale of the 768P base), plus $0.30 per detected shot after the first when per-shot frames are on, plus $0.24 when \`image_url\` is omitted and \`character_prompt\` is used; expect about 50 s of generation per clip plus about 90 s per four shots. Preflight with \`POST /api/character-swap/estimate\` (\`video_url\`, \`image_url\`, \`resolution\`, \`prompt\`), then poll \`GET /api/video-jobs/{job_id}\` for \`result.video_url\`, \`result.swapped_image_url\`, and \`result.chunks_completed\`.

Exact motion lane: add \`{"kind":"exact"}\` (and optional \`{"characters":2}\`, \`{"resolution":"720p"|"580p"}\`) and the job instead tracks every performer with a pose model, hides all but one performer per pass, runs Wan 2.2 Animate replace with that performer's crop from the swapped frame, and composites the replaced performers back onto the untouched footage, so choreography, cuts, camera moves and background are frame-identical; \`result.pose_error\` reports the measured joint error. Pricing is $0.24 per source second per performer at 720p and $0.18 at 580p; expect roughly one minute of generation per second of source per performer, passes run in parallel.
Recast lane: add \`{"kind":"recast","reference_image_urls":["https://...png"]}\` (one photo per new person, 1-4, left to right; optional \`prompt\` for who becomes whom, \`resolution\` \`768P\`|\`1080P\` default 1080P, \`seed\`) with \`video_url\` and the job runs MiniMax H3 Max Recast: every main person is replaced in every shot they appear in while the source motion, camera, cut timing and soundtrack are kept. The source must be 5-30 s with no shot over 15 s; no \`image_url\` or frame redraw is needed (a single \`image_url\` is accepted as the one photo). If the primary engine fails the job continues on the self-hosted H3 swap-LoRA engine at no extra charge where the MiniMax H3 license allows it. Pricing is $0.66 per source second at 768P and $0.75 at 1080P, 5 s minimum. Preflight with \`POST /api/character-swap/estimate\` using the same body, then poll \`GET /api/video-jobs/{job_id}\` for \`result.video_url\`.
LoRA lane: add \`{"kind":"lora"}\` (optional \`{"resolution":"480p"|"768p"}\`, \`{"service_tier":"standard"|"fast"}\`, \`{"include_audio":false}\` to drop the original soundtrack) and the job runs MiniMax H3 Ref2VA with the Akatz character-swap LoRA: the source clip is <Video 1>, \`image_url\` (or an image drawn from \`character_prompt\`) is <Picture 1>, and one pass replaces every person left to right while the source room, camera, lighting and motion are kept. Name who replaces whom in \`prompt\` (a default is used when omitted). The source is split at detected cuts into clips of at most 5 s, clips inside a shot overlap by 0.25 s and are cross-faded, cuts stay hard, and the original audio goes back on top; \`result.chunks_completed\` reports progress. Standard is the 20-step recipe with a verified step cache; fast uses the 4-step Turbo LoRA (about 2.8x quicker). Pricing is $0.15 per source second at 480p (832x480 for 16:9), $0.13 in the fast tier, and 4x that at 768p (1344x768), 5 s minimum, plus a small per-image fee when \`image_url\` is omitted. Expect about 20 s of generation per source second in the standard tier, with clips rendered in parallel. Preflight with \`POST /api/character-swap/estimate\` using the same body. Outputs carry no watermark.

## Reference video (Seedance 2.0)
POST \`/api/service\` with \`{"service":"reference-video","prompt":"Recreate @Video1 shot for shot with the robot from @Image1 ...","reference_image_urls":["https://...png"],"reference_video_urls":["https://...mp4"],"reference_audio_urls":["https://...mp3"],"model":"mini","resolution":"720p","duration":0,"aspect_ratio":"auto","include_audio":false,"preserve_audio":true}\`. Up to 9 reference images, 3 reference videos and 3 audio clips (12 files total); at least one image or video is required. \`model\` is \`mini\` or \`pro\`; \`resolution\` is \`480p\`|\`720p\` (mini) or \`480p\`|\`720p\`|\`1080p\` (pro). \`duration\` is 0 to follow the reference video or 4-15 seconds; \`aspect_ratio\` is \`auto\`|\`16:9\`|\`9:16\`|\`1:1\`|\`4:3\`|\`3:4\`|\`21:9\`. \`preserve_audio\` (default true) lays the first audio reference, or the first reference video's soundtrack, under the result; \`include_audio\` (default false) lets the model generate its own audio. The audio slots accept any media file including mp4/mov/webm video: only the audio track is extracted, so pass a video URL as \`reference_audio_urls\` to reuse its soundtrack. A single reference video may run up to 60 s: the server splits it at detected cuts into <=15 s segments, renders them, and joins them back together (\`long\` true and \`segments\` N in the response). Preflight with \`POST /api/reference-video/estimate\` using the same fields; both endpoints return \`estimated_cost_usd\`, \`estimated_credits\`, \`segments\`, \`long\`, \`output_seconds\`, \`reference_video_seconds\`, \`usd_per_output_second\`, \`usd_per_reference_video_second\`, \`keeps_soundtrack\` and \`estimated_generation_seconds\`, and the service call adds \`result.job_id\`/\`result.status_url\`. Poll the status URL for \`job.status\` (queued|processing|completed|failed|payment_required), \`job.error\`, \`job.result.stage\` (prepare|video|mux|completed), \`segments_total\`, \`segments_completed\`, \`video_url\`, \`duration_seconds\`, \`charged_usd\` and \`credits_used\`. Seedance refuses references or prompts that show or name real people: use face-free references (robots, characters, products, scenes) and describe people in words. Pricing: Mini $0.23 per output second + $0.14 per reference-video second at 720p ($0.11 + $0.07 at 480p); Pro $0.46 + $0.27 at 720p, $0.20 + $0.12 at 480p, $1.02 + $0.61 at 1080p.

## Production tools
POST \`/api/service\` with \`{"service":"<name>","image_url"?,"model_url"?,"model_urls"?,"video_url"?,"prompt"?,"duration"?,"params":{...}}\`. Services: destruction-studio, exploded-view, toon-shader, blender-scene (hosted Blender; MP4 + poster + editable .blend; render length goes in \`params.duration\`), image-to-3d (GLB), vectorize (layered SVG), shot-cleanup (object removal, $0.24/s, max 30 s, top-level \`duration\`), motion-fx (pose-tracked fight effects, \`params.preset\` anime-fight|ki-aura|lightning|neon-trails|game-hud|spotlight|slowmo-impacts|exaggerate|echo, \`params.aspect\` 9:16|4:5|1:1|16:9 smart-reframes to follow the action, \`params.audio_start\` seconds to skip a song intro, $0.06/s min $0.15, max 20 s), beat-drop (song-synced effects, needs top-level \`audio_url\`, $0.04/s min $0.10, max 30 s), motion-track (pose tracking: \`tracks_url\`, \`signals_url\`, \`preview_url\`, \`guide_url\`, $0.02/s min $0.05, max 60 s) and motion-score (motion-synced soundtrack, optional \`audio_url\`, $0.05/s min $0.20, max 30 s). Motion tools take a top-level \`duration\`. Returns 202 with \`result.job_id\`; vectorize and image-to-3d may complete inline. Poll \`GET /api/video-jobs/{job_id}\` for \`job.result\` (\`video_url\`, \`poster_url\`, \`blend_url\`, \`glb_url\`, \`svg_url\`, \`palette\`, \`layers\`, \`stage\`). Upload files with \`POST /api/studio/assets/presign\` (content_type such as model/gltf-binary). MCP server: \`https://manifoldgen.com/api/mcp\`.

## Generate voices
POST \`/api/voice/generate\` with a model ID, text, and optional delivery/audio controls. Discover the live model catalog at \`GET /api/voice/models\`. Batch size is 1–4. Successful results contain durable private \`audio_url\` values and exact usage charges.

## Extend video
POST \`/api/studio/extend-video\` with \`{"video_url":"https://...","prompt":"continue the camera move","duration":5}\`. Authenticate with the same Bearer key, then poll the returned job/status URL if supplied.

\`GET /api/pricing\` returns the current video quality, resolution, duration, dollar, and credit matrix. Handle 401 (key), 402 (credits), 429/503 (retry with backoff).`;

function CodeBlock({ children }: { children: string }) {
  return (
    <pre className="overflow-x-auto rounded-2xl border border-white/10 bg-black/45 p-4 text-[13px] leading-6 text-white/75">
      <code>{children}</code>
    </pre>
  );
}

export default function ApiDocsPage() {
  return (
    <main className="min-h-screen bg-[var(--color-ink)] text-white">
      <header className="sticky top-0 z-20 border-b border-white/10 bg-[#07070a]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4">
          <Link href="/" className="inline-flex items-center gap-2 text-sm text-white/65 hover:text-white">
            <ArrowLeft size={16} /> ManifoldGen
          </Link>
          <Link href="/account" className="rounded-full bg-[var(--color-accent-solid)] px-4 py-2 text-sm font-semibold">
            Get an API key
          </Link>
        </div>
      </header>

      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-12 lg:grid-cols-[220px_minmax(0,1fr)]">
        <aside className="hidden lg:block">
          <nav className="sticky top-24 space-y-1 text-sm text-white/55">
            <a href="#quickstart" className="block py-1.5 hover:text-white">Quickstart</a>
            <a href="#keys" className="block py-1.5 hover:text-white">Scoped keys</a>
            <a href="#cli" className="block py-1.5 hover:text-white">CLI &amp; agents</a>
            <a href="#video" className="block py-1.5 hover:text-white">Generate video</a>
            <a href="#jobs" className="block py-1.5 hover:text-white">Poll a job</a>
            <a href="#images" className="block py-1.5 hover:text-white">Generate images</a>
            <a href="#image-utilities" className="block py-1.5 hover:text-white">Image utilities</a>
            <a href="#anima" className="block py-1.5 hover:text-white">Anima character art</a>
            <a href="#audio" className="block py-1.5 hover:text-white">Generate audio</a>
            <a href="#voice" className="block py-1.5 hover:text-white">Generate voices</a>
            <a href="#production" className="block py-1.5 hover:text-white">Production tools</a>
            <a href="#pricing" className="block py-1.5 hover:text-white">Pricing</a>
            <a href="#errors" className="block py-1.5 hover:text-white">Errors</a>
          </nav>
        </aside>

        <article className="min-w-0 max-w-3xl">
          <div className="mb-14">
            <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-white/65">
              <Code2 size={13} /> REST API
            </div>
            <h1 className="font-display text-4xl font-700 tracking-tight md:text-6xl">Build with ManifoldGen</h1>
            <p className="mt-5 max-w-2xl text-lg leading-8 text-white/60">
              Generate native video, production-ready images, and original music through one small JSON API.
              Pay only for successful generations.
            </p>
            <div className="mt-5"><CopyMarkdownButton markdown={llmMarkdown} /></div>
          </div>

          <section id="quickstart" className="scroll-mt-28 border-t border-white/10 py-10">
            <h2 className="font-display text-2xl font-700">Quickstart</h2>
            <div className="mt-6 grid gap-3 sm:grid-cols-3">
              {[
                [KeyRound, '1. Create a key', 'Sign in on Account and copy your API key.'],
                [WalletCards, '2. Add credits', 'Credits are pay-as-you-go and never expire.'],
                [Sparkles, '3. Generate', 'Send a prompt, then poll the returned job URL.'],
              ].map(([Icon, title, copy]) => {
                const ItemIcon = Icon as typeof KeyRound;
                return (
                  <div key={String(title)} className="rounded-2xl border border-white/10 bg-white/[0.035] p-4">
                    <ItemIcon size={18} className="text-[var(--color-accent-2)]" />
                    <h3 className="mt-3 text-sm font-semibold">{String(title)}</h3>
                    <p className="mt-1 text-sm leading-6 text-white/50">{String(copy)}</p>
                  </div>
                );
              })}
            </div>
            <p className="mt-6 text-sm leading-6 text-white/60">
              Send your key as <code className="rounded bg-white/10 px-1.5 py-0.5 text-white">Authorization: Bearer …</code>.
              Keep it on your server; never ship it in public browser code.
            </p>
          </section>

          <section id="keys" className="scroll-mt-28 border-t border-white/10 py-10">
            <h2 className="font-display text-2xl font-700">Scoped keys</h2>
            <p className="mt-4 text-sm leading-6 text-white/60">
              Create keys limited to the scopes a job needs, with an optional expiry, on the Account page or through the API.
              Send them as <code className="rounded bg-white/10 px-1.5 py-0.5 text-white">Authorization: Bearer …</code> or{' '}
              <code className="rounded bg-white/10 px-1.5 py-0.5 text-white">X-API-Key</code>. <code className="rounded bg-white/10 px-1.5 py-0.5 text-white">GET /api/keys/scopes</code> lists
              the scopes: generate:image, generate:video, generate:audio, generate:tools, train:lora, gallery:read, jobs:read, jobs:write, credits:read, account:write and mcp.
            </p>
            <p className="mt-3 text-sm leading-6 text-white/60">
              A key with <code className="rounded bg-white/10 px-1.5 py-0.5 text-white">keys:manage</code> is the management key: it calls{' '}
              <code className="rounded bg-white/10 px-1.5 py-0.5 text-white">GET/POST /api/keys</code>,{' '}
              <code className="rounded bg-white/10 px-1.5 py-0.5 text-white">POST /api/keys/&#123;id&#125;/rotate</code> (optional grace_seconds up to 86400) and{' '}
              <code className="rounded bg-white/10 px-1.5 py-0.5 text-white">DELETE /api/keys/&#123;id&#125;</code>. Secrets are returned once. A missing scope returns
              403 <code className="rounded bg-white/10 px-1.5 py-0.5 text-white">insufficient_scope</code> with <code className="rounded bg-white/10 px-1.5 py-0.5 text-white">error.required_scope</code>.
              Your original account key keeps working with every scope except keys:manage.
            </p>
          </section>

          <section id="cli" className="scroll-mt-28 border-t border-white/10 py-10">
            <h2 className="font-display text-2xl font-700">CLI &amp; agents</h2>
            <p className="mb-5 mt-3 leading-7 text-white/55">
              One install for terminals, Claude Code, Codex and Cursor. Login approves this computer in the browser; no key copying.
            </p>
            <CodeBlock>{cliSetup}</CodeBlock>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-white/10 bg-white/[0.035] p-4">
                <Terminal size={18} className="text-[var(--color-accent-2)]" />
                <h3 className="mt-3 text-sm font-semibold">mg CLI</h3>
                <p className="mt-1 text-sm leading-6 text-white/50">Uploads local files, polls jobs, downloads outputs. <code>--json</code> on every command.</p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.035] p-4">
                <Bot size={18} className="text-[var(--color-accent-2)]" />
                <h3 className="mt-3 text-sm font-semibold">Agent skills</h3>
                <p className="mt-1 text-sm leading-6 text-white/50">Destruction, exploded view, toon shader, Blender scenes, vectorize, shot cleanup, color grade and more.</p>
              </div>
            </div>
            <h3 className="mb-3 mt-7 text-sm font-semibold text-white/80">Examples</h3>
            <CodeBlock>{cliExamples}</CodeBlock>
            <h3 className="mb-3 mt-7 text-sm font-semibold text-white/80">MCP</h3>
            <CodeBlock>{mcpSetup}</CodeBlock>
            <p className="mt-4 text-sm leading-6 text-white/45">Run <code>mg mcp config</code> for Codex and Cursor snippets. Check prices with <code>mg pricing</code> before generating.</p>
          </section>

          <section id="video" className="scroll-mt-28 border-t border-white/10 py-10">
            <h2 className="font-display text-2xl font-700">Generate video</h2>
            <p className="mb-5 mt-3 leading-7 text-white/55">Creates an asynchronous video job. Audio is enabled by default.</p>
            <CodeBlock>{createVideo}</CodeBlock>
            <h3 className="mb-3 mt-7 text-sm font-semibold text-white/80">202 Accepted</h3>
            <CodeBlock>{queuedResponse}</CodeBlock>
            <div className="mt-6 overflow-hidden rounded-2xl border border-white/10 text-sm">
              {[
                ['size', 'preview | balanced | native | audio', 'balanced'],
                ['duration', '4–60 seconds (audio: up to 45)', '5'],
                ['aspect_ratio', '16:9, 9:16, 1:1, 4:3, 3:4, 21:9', '16:9'],
                ['num_steps', '8–30; more steps increase time and price', '20'],
                ['include_audio', 'Generate native audio when available', 'true'],
                ['output_format', 'webm-av1 | mp4-h264', 'webm-av1'],
                ['latent_upscale', 'Sample at base size, then a learned clean-latent 2× upscaler runs before decode (2× output resolution). Omit to use the worker default', 'unset'],
              ].map(([name, detail, fallback]) => (
                <div key={name} className="grid gap-1 border-b border-white/10 px-4 py-3 last:border-0 sm:grid-cols-[130px_1fr_100px]">
                  <code className="text-[var(--color-accent-2)]">{name}</code>
                  <span className="text-white/55">{detail}</span>
                  <span className="text-white/35">Default: {fallback}</span>
                </div>
              ))}
            </div>
          </section>

          <section id="jobs" className="scroll-mt-28 border-t border-white/10 py-10">
            <h2 className="font-display text-2xl font-700">Poll a job</h2>
            <p className="mb-5 mt-3 leading-7 text-white/55">
              Poll every 2–5 seconds until <code>status</code> is <code>completed</code>. Completed responses include
              the durable video URL, actual cost, and credits used.
            </p>
            <CodeBlock>{pollJob}</CodeBlock>
            <div className="mt-5 flex items-start gap-3 rounded-2xl border border-amber-300/15 bg-amber-300/[0.06] p-4 text-sm leading-6 text-amber-100/70">
              <Clock3 size={17} className="mt-1 shrink-0" /> Store the job ID. Jobs survive client disconnects and can be recovered later.
            </div>
          </section>

          <section id="images" className="scroll-mt-28 border-t border-white/10 py-10">
            <h2 className="font-display text-2xl font-700">Generate images</h2>
            <p className="mb-5 mt-3 leading-7 text-white/55">Image requests return synchronously and start at 4 credits.</p>
            <CodeBlock>{createImage}</CodeBlock>
          </section>

          <section id="image-utilities" className="scroll-mt-28 border-t border-white/10 py-10">
            <h2 className="font-display text-2xl font-700">Resize and remove backgrounds</h2>
            <p className="mt-3 leading-7 text-white/55">POST /api/service with your bearer key. Smart Resize accepts up to six target sizes, 64-2048 px per side; each returns one composition-aware PNG. $0.06 per request + $0.18 per size. Background removal is $0.03 per transparent PNG. Both use the existing credits and refund backend failures.</p>
            <CodeBlock>{`{"service":"smart-resize","image_url":"https://...png","target_sizes":["1024x1024","1080x1920"],"prompt":"keep the label legible"}`}</CodeBlock>
            <CodeBlock>{`{"service":"remove-background","image_url":"https://...png"}`}</CodeBlock>
            <p className="mt-3 text-sm text-white/55">Outputs: result.data[].url; saved_image_urls contains durable gallery copies when storage succeeds. Smart Resize can change details and text; review the result before publishing.</p>
          </section>

          <section id="anima" className="scroll-mt-28 border-t border-white/10 py-10">
            <h2 className="font-display text-2xl font-700">Generate Anima character art</h2>
            <p className="mb-5 mt-3 leading-7 text-white/55">
              One anime-native illustration per asynchronous request for a fixed $0.04. Check <code>GET /api/anima/status</code> before dispatch; the route fails closed until commercial model licensing and GPU capacity are both active.
            </p>
            <CodeBlock>{createAnima}</CodeBlock>
            <p className="mt-4 text-sm leading-6 text-white/45">Canvas sides are 512–1536 pixels, divisible by 16, with at most 1,048,576 total pixels. Poll the returned video-job status URL; the completed result contains <code>image_url</code>.</p>
          </section>

          <section id="audio" className="scroll-mt-28 border-t border-white/10 py-10">
            <h2 className="font-display text-2xl font-700">Generate music and sound effects</h2>
            <p className="mb-5 mt-3 leading-7 text-white/55">
              Use the audio umbrella with a <code>kind</code>, or call the dedicated <code>music</code> and <code>sfx</code> services.
              Both persist as durable audio assets and become searchable by meaning.
            </p>
            <h3 className="mb-3 text-sm font-semibold text-white/80">Audio umbrella</h3>
            <CodeBlock>{createAudio}</CodeBlock>
            <h3 className="mb-3 mt-7 text-sm font-semibold text-white/80">Music · synchronous · 30–300 seconds</h3>
            <CodeBlock>{createMusic}</CodeBlock>
            <h3 className="mb-3 mt-7 text-sm font-semibold text-white/80">200 OK</h3>
            <CodeBlock>{audioResponse}</CodeBlock>
            <h3 className="mb-3 mt-7 text-sm font-semibold text-white/80">SFX · asynchronous · 4–45 seconds</h3>
            <CodeBlock>{createSFX}</CodeBlock>
            <h3 className="mb-3 mt-7 text-sm font-semibold text-white/80">202 Accepted</h3>
            <CodeBlock>{sfxQueuedResponse}</CodeBlock>
            <p className="mt-4 text-sm leading-6 text-white/50">Poll the returned status URL. A completed SFX job contains <code>audio_id</code>, <code>audio_url</code>, final cost, and credits used.</p>
            <h3 className="mb-3 mt-7 text-sm font-semibold text-white/80">Search public audio</h3>
            <p className="mb-5 text-sm leading-6 text-white/50">
              Search needs no key for public assets. Add your Bearer key to include your private audio in the results.
            </p>
            <CodeBlock>{searchAudio}</CodeBlock>
          </section>

          <section id="voice" className="scroll-mt-28 border-t border-white/10 py-10">
            <h2 className="font-display text-2xl font-700">Generate voices</h2>
            <p className="mb-5 mt-3 leading-7 text-white/55">
              Generate one to four durable voice takes with Seed Audio, ElevenLabs, Qwen, MiniMax, Seed Speech, Google, or Grok.
              Call <code>GET /api/voice/models</code> for live pricing and model-specific controls.
            </p>
            <CodeBlock>{createVoice}</CodeBlock>
          </section>

          <section id="production" className="scroll-mt-28 border-t border-white/10 py-10">
            <h2 className="font-display text-2xl font-700">Production tools</h2>
            <p className="mb-5 mt-3 leading-7 text-white/55">Hosted Blender renders, photo to 3D, vectorizing and shot cleanup through <code>POST /api/service</code>. Jobs return 202; poll <code>/api/video-jobs/:id</code> and read <code>job.result.stage</code> while processing. Charged only on success. Also available as MCP tools at <code>/api/mcp</code>. <Link href="/tools/production" className="text-[var(--color-accent-2)]">Production suite</Link></p>
            <CodeBlock>{`{"service":"destruction-studio","params":{"subject":"tower","material":"glass","impact":"ball","pieces":64,"quality":"draft"}}`}</CodeBlock>
            <div className="mt-6 overflow-hidden rounded-2xl border border-white/10 text-sm">
              <div className="hidden gap-2 border-b border-white/10 bg-white/[0.03] px-4 py-2 text-xs text-white/55 sm:grid sm:grid-cols-[140px_1fr_1fr_130px]"><span>Service</span><span>Inputs</span><span>Outputs</span><span>Price</span></div>
              {[...PRODUCTION_TOOLS, ...MOTION_TOOLS.filter((tool) => !tool.variantOf)].map((tool) => (
                <div key={tool.service} className="grid gap-1 border-b border-white/10 px-4 py-3 last:border-0 sm:grid-cols-[140px_1fr_1fr_130px] sm:gap-2">
                  <Link href={`/tools/${tool.slug}`}><code className="text-[var(--color-accent-2)]">{tool.service}</code></Link>
                  <span className="break-words text-white/55">{tool.inputsDoc}</span>
                  <span className="break-words text-white/45">{tool.outputs}</span>
                  <span className="text-white/70">{tool.priceDoc}</span>
                </div>
              ))}
            </div>
          </section>

          <section id="pricing" className="scroll-mt-28 border-t border-white/10 py-10">
            <h2 className="font-display text-2xl font-700">Clear, usage-based pricing</h2>
            <p className="mt-3 leading-7 text-white/55">
              Choose a quality tier and duration up front. Every request returns the same preflight dollar and credit
              estimate shown below; completed video jobs settle from measured generation time and include the final charge.
            </p>
            <PricingTable />
          </section>

          <section id="errors" className="scroll-mt-28 border-t border-white/10 py-10">
            <h2 className="font-display text-2xl font-700">Errors</h2>
            <div className="mt-5 space-y-3 text-sm text-white/60">
              {[
                ['400', 'Invalid request or unsupported option'],
                ['401', 'Missing or invalid API key'],
                ['402', 'Not enough credits to release the result'],
                ['404', 'Job or resource not found'],
                ['429 / 503', 'Capacity unavailable; retry with backoff'],
              ].map(([code, meaning]) => (
                <div key={code} className="flex gap-4"><code className="w-20 text-white">{code}</code><span>{meaning}</span></div>
              ))}
            </div>
            <div className="mt-8 flex items-center gap-2 text-sm text-white/50"><Check size={16} className="text-[var(--color-accent-2)]" /> JSON responses use a stable <code>error</code> message.</div>
          </section>
        </article>
      </div>
    </main>
  );
}
