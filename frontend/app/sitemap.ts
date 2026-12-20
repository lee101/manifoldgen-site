import { articles } from './blog/articles';
import { guides } from './blog/guides/registry';
import type { MetadataRoute } from 'next';
import { VIDEO_GENERATORS } from '@/lib/video-generators';
import { CURATED_SEARCH_PAGES } from '@/lib/search-pages';
import { USE_CASES } from '@/lib/seo/usecases';
import { COMPARISONS } from '@/lib/seo/comparisons';
import { BEST_TOPICS } from '@/lib/seo/best-topics';
import { VIDEO_MODELS } from '@/lib/seo/models';
import { CATEGORIES, comparePairs } from '@/lib/seo/benchmarks';
import { VIDEO_CONTROL_TOOLS } from '@/lib/video-controls';
import { PROMPT_TOOLS } from '@/lib/prompt-tools';

export const dynamic = 'force-static';

export default function sitemap(): MetadataRoute.Sitemap {
  const base = 'https://manifoldgen.com';
  const now = new Date();
  const staticRoutes = ['', '/tools', '/tool/animate-video', '/tool/image-editor', '/tool/anima', '/voice', '/api', '/api/video-generators', '/studio', '/blog', '/blog/anime-styles', '/blog/guides', '/account', '/privacy', '/terms', '/ai-video-generator', '/compare', '/best', '/models', '/leaderboard', '/prompts', '/invite'];
  const toolSlugs = ['make-image', 'style-transfer', 'h3-image', 'h3-image-editor', 'character-animator', 'video-background-remover', 'music-generator', 'music-restyle', 'lyric-music', 'voice-enhancer', 'lofi-loop', 'lyria', 'gemini-tts', 'cinematic-cameras', 'relight', 'smart-resize', 'color-grade', 'shader-fx', 'crazy-captions', 'image-background-remover', 'inpaint', 'image-upscale', 'outpaint', 'moodboard', 'nano-banana', 'grok-imagine', 'flux-2', 'gpt-image', 'video-remake', 'character-swap', 'character-swap-exact', 'character-swap-lora', 'character-recast', 'orbit-video', 'flux-3-max-video', 'reference-video', 'trailer-agent', 'video-dramatizer', 'production', 'destruction-studio', 'exploded-view', 'toon-shader', 'blender-scene', 'image-to-3d', 'vectorize', 'shot-cleanup', 'motion-fx', 'anime-fight-fx', 'ki-aura-fx', 'lightning-fx', 'fight-game-hud', 'motion-exaggerate-fx', 'afterimage-fx', 'fight-reel-reframe', 'beat-drop-fx', 'motion-tracker', 'motion-score', 'track-blur', 'sticky-overlay', 'flow-fx', 'reactive-fx', 'mask-propagate', 'pose-library', 'pose-puppet', 'anime-pose-control', 'anime-scene-control', 'anime-depth-control', 'anime-sketch-control'];
  return [
    ...staticRoutes.map((path) => ({ url: `${base}${path}`, lastModified: now, changeFrequency: path === '' ? 'daily' as const : 'weekly' as const, priority: path === '' ? 1 : 0.8 })),
    ...VIDEO_GENERATORS.flatMap((generator) => [
      { url: `${base}/tools/${generator.slug}`, lastModified: now, changeFrequency: 'weekly' as const, priority: 0.8 },
      { url: `${base}/api/video-generators/${generator.slug}`, lastModified: now, changeFrequency: 'weekly' as const, priority: 0.75 },
    ]),
    ...VIDEO_CONTROL_TOOLS.map((tool) => ({ url: `${base}/tools/${tool.slug}`, lastModified: now, changeFrequency: 'weekly' as const, priority: 0.85 })),
    ...toolSlugs.map((slug) => ({ url: `${base}/tools/${slug}`, lastModified: now, changeFrequency: 'weekly' as const, priority: 0.8 })),
    ...articles.map(({ slug, date }) => ({ url: `${base}/blog/${slug}`, lastModified: new Date(`${date}T00:00:00Z`), changeFrequency: 'monthly' as const, priority: 0.7 })),
    ...CURATED_SEARCH_PAGES.map(({ slug }) => ({ url: `${base}/search/${slug}`, changeFrequency: 'weekly' as const, priority: 0.7 })),
    ...USE_CASES.map(({ slug }) => ({ url: `${base}/ai-video-generator/${slug}`, lastModified: now, changeFrequency: 'weekly' as const, priority: 0.75 })),
    ...COMPARISONS.map(({ slug }) => ({ url: `${base}/compare/${slug}`, lastModified: now, changeFrequency: 'weekly' as const, priority: 0.75 })),
    ...BEST_TOPICS.map(({ slug }) => ({ url: `${base}/best/${slug}`, lastModified: now, changeFrequency: 'weekly' as const, priority: 0.75 })),
    ...VIDEO_MODELS.map(({ slug }) => ({ url: `${base}/models/${slug}`, lastModified: now, changeFrequency: 'weekly' as const, priority: 0.75 })),
    ...CATEGORIES.map((category) => ({ url: `${base}/best/${category.key}`, lastModified: now, changeFrequency: 'weekly' as const, priority: 0.75 })),
    ...comparePairs().map((pair) => ({ url: `${base}/compare/${pair.slug}`, lastModified: now, changeFrequency: 'weekly' as const, priority: 0.75 })),
    ...guides.map(({ slug }) => ({ url: `${base}/blog/guides/${slug}`, lastModified: now, changeFrequency: 'weekly' as const, priority: 0.7 })),
    ...PROMPT_TOOLS.map(({ slug }) => ({ url: `${base}/prompts/${slug}`, lastModified: now, changeFrequency: 'weekly' as const, priority: 0.85 })),
  ];
}
