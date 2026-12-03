import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FRONTEND_ORIGIN = 'https://unfazed-flame-zeta.vercel.app';
const GENERIC_DESCRIPTION = 'Explore this therapist’s public profile and learn more about their practice on Unfazed.';
const FALLBACK_IMAGE = `${FRONTEND_ORIGIN}/unfazed-profile-share.png`;
const CACHE_CONTROL = 'public, s-maxage=60, stale-while-revalidate=300';
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const FUNCTION_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));

async function readIncludedShell() {
  // Vercel can set cwd to the function bundle directory. Resolve the file from
  // both the project root and this module so the included asset works in either layout.
  const candidates = [
    path.resolve(process.cwd(), 'dist', 'index.html'),
    path.resolve(FUNCTION_DIRECTORY, '..', 'dist', 'index.html'),
  ];
  let lastError;
  for (const candidate of new Set(candidates)) {
    try {
      return await readFile(candidate, 'utf8');
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

export function isPublicSlug(slug) {
  return typeof slug === 'string' && SLUG_PATTERN.test(slug) && !new Set([
    'api', 'dashboard', 'login', 'register', 'intake', 'client-chat',
  ]).has(slug);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

function safeImageUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return FALLBACK_IMAGE;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || !url.hostname || url.username || url.password) return FALLBACK_IMAGE;
    return url.href;
  } catch {
    return FALLBACK_IMAGE;
  }
}

function buildMetadata(profile, requestedSlug) {
  const name = typeof profile.name === 'string' && profile.name.trim() ? profile.name.trim() : 'Therapist on Unfazed';
  const bio = typeof profile.bio === 'string' ? profile.bio.trim() : '';
  const description = (bio || GENERIC_DESCRIPTION).slice(0, 300);
  const slug = typeof profile.slug === 'string' && isPublicSlug(profile.slug) ? profile.slug : requestedSlug;
  const canonicalUrl = `${FRONTEND_ORIGIN}/${encodeURIComponent(slug)}`;
  const imageUrl = safeImageUrl(profile.profileImage);
  return { title: `${name} | Therapist on Unfazed`, description, canonicalUrl, imageUrl };
}

export function injectMetadata(shell, profile, requestedSlug) {
  const metadata = buildMetadata(profile, requestedSlug);
  const title = escapeHtml(metadata.title);
  const description = escapeHtml(metadata.description);
  const image = escapeHtml(metadata.imageUrl);
  const canonical = escapeHtml(metadata.canonicalUrl);
  const headTags = [
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    '<meta property="og:type" content="profile" />',
    `<meta property="og:url" content="${canonical}" />`,
    `<meta property="og:image" content="${image}" />`,
    '<meta name="twitter:card" content="summary_large_image" />',
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${description}" />`,
    `<meta name="twitter:image" content="${image}" />`,
  ].join('\n    ');
  return shell
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${title}</title>`)
    .replace(/<meta\s+name="description"\s+content="[^"]*"\s*\/>/i, `<meta name="description" content="${description}" />`)
    .replace(/<\/head>/i, `    ${headTags}\n  </head>`);
}

export function createProfileHandler({
  fetchImpl = fetch,
  readShell = readIncludedShell,
  apiBaseUrl = process.env.UNFAZED_API_BASE_URL,
} = {}) {
  return async function profileHandler(req, res) {
    const slugValue = req.query?.slug;
    const slug = Array.isArray(slugValue) ? slugValue[0] : slugValue;
    if (req.method !== 'GET' || !isPublicSlug(slug)) {
      res.statusCode = req.method === 'GET' ? 404 : 405;
      res.setHeader('Allow', 'GET');
      res.end('Not found');
      return;
    }

    let shell;
    try {
      shell = await readShell();
    } catch (error) {
      // Stack traces identify deployment bundle/path issues without exposing request data.
      console.error('[profile-og] shell_read_failed', error?.stack || error?.name || 'UnknownError');
      res.statusCode = 500;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Profile page unavailable');
      return;
    }
    let profile = null;
    if (!apiBaseUrl) {
      console.warn('[profile-og] backend_base_url_missing');
    } else {
      try {
        const apiUrl = new URL(`${apiBaseUrl.replace(/\/$/, '')}/therapists/${encodeURIComponent(slug)}`);
        if (apiUrl.protocol === 'https:' || apiUrl.hostname === 'localhost' || apiUrl.hostname === '127.0.0.1') {
          const response = await fetchImpl(apiUrl, { signal: AbortSignal.timeout(4000) });
          if (response.ok) {
            const body = await response.json();
            const candidate = body?.success === true ? body.therapist : null;
            if (candidate && typeof candidate === 'object') {
              // Explicit allowlist: never serialize arbitrary API or private fields.
              profile = {
                name: candidate.name,
                slug: candidate.slug,
                bio: candidate.bio,
                profileImage: candidate.profileImage,
              };
            }
            console.info(`[profile-og] backend_response status=${response.status} profile_found=${Boolean(profile)}`);
          } else {
            console.warn(`[profile-og] backend_response status=${response.status}`);
          }
        } else {
          console.warn('[profile-og] backend_base_url_rejected protocol');
        }
      } catch (error) {
        // A missing profile or unavailable Render API still serves the normal SPA.
        console.warn('[profile-og] backend_fetch_failed', error?.name || 'UnknownError');
      }
    }

    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', profile ? CACHE_CONTROL : 'public, s-maxage=5, stale-while-revalidate=15');
    res.end(profile ? injectMetadata(shell, profile, slug) : shell);
  };
}

export default createProfileHandler();
