import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createProfileHandler, injectMetadata, isPublicSlug } from './profile.js';

const shell = '<!doctype html><html><head><meta name="description" content="A calmer way to manage your therapy practice." /><title>Unfazed — Care for your practice</title></head><body><div id="root"></div><script type="module" src="/src/main.jsx"></script></body></html>';

function mockResponse() {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(body) { this.body = body; },
  };
}

function makeRequest(slug, method = 'GET') {
  return { method, query: { slug } };
}

function compileVercelSource(source) {
  const parameter = source.match(/^\/:([a-zA-Z][a-zA-Z0-9_]*)\((.*)\)$/);
  return {
    parameterName: parameter?.[1] ?? null,
    pattern: new RegExp(parameter ? `^/(${parameter[2]})$` : source.startsWith('^') ? source : `^${source}$`),
  };
}

function applyVercelRewrite(rewrite, pathname) {
  const { parameterName, pattern } = compileVercelSource(rewrite.source);
  const match = pattern.exec(pathname);
  if (!match) return null;
  const destination = parameterName
    ? rewrite.destination.replace(`:${parameterName}`, match[1])
    : rewrite.destination.replace(/\$(\d+)/g, (_, index) => match[Number(index)] ?? '');
  return { destination, match };
}

test('different public slugs get distinct initial HTML metadata', async () => {
  const handler = createProfileHandler({
    apiBaseUrl: 'https://backend.example/api',
    readShell: async () => shell,
    fetchImpl: async (url) => {
      const slug = new URL(url).pathname.split('/').at(-1);
      return { ok: true, json: async () => ({ success: true, therapist: { slug, name: slug === 'ava-lee' ? 'Ava Lee' : 'Mina Ray', bio: `About ${slug}`, profileImage: `https://images.example/${slug}.jpg` } }) };
    },
  });
  const first = mockResponse();
  const second = mockResponse();
  await handler(makeRequest('ava-lee'), first);
  await handler(makeRequest('mina-ray'), second);
  assert.match(first.body, /<meta property="og:title" content="Ava Lee \| Therapist on Unfazed"/);
  assert.match(first.body, /<meta property="og:url" content="https:\/\/unfazed-flame-zeta\.vercel\.app\/ava-lee"/);
  assert.match(second.body, /<meta property="og:title" content="Mina Ray \| Therapist on Unfazed"/);
  assert.notEqual(first.body, second.body);
  assert.match(first.headers['cache-control'], /s-maxage=60/);
});

test('missing bio and image use generic safe metadata fallbacks', () => {
  const html = injectMetadata(shell, { name: 'Ava Lee', slug: 'ava-lee', bio: '', profileImage: '' }, 'ava-lee');
  assert.match(html, /og:description" content="Explore this therapist/);
  assert.match(html, /og:image" content="https:\/\/unfazed-flame-zeta\.vercel\.app\/unfazed-profile-share\.png/);
  assert.match(html, /twitter:card" content="summary_large_image/);
});

test('unknown slug returns generic SPA shell without therapist metadata', async () => {
  const handler = createProfileHandler({ apiBaseUrl: 'https://backend.example/api', readShell: async () => shell, fetchImpl: async () => ({ ok: false, status: 404 }) });
  const response = mockResponse();
  await handler(makeRequest('unknown-person'), response);
  assert.equal(response.statusCode, 200);
  assert.equal(response.body, shell);
  assert.match(response.headers['cache-control'], /s-maxage=5/);
});

test('backend failure returns the generic SPA shell', async () => {
  const handler = createProfileHandler({ apiBaseUrl: 'https://backend.example/api', readShell: async () => shell, fetchImpl: async () => { throw new Error('backend unavailable'); } });
  const response = mockResponse();
  await handler(makeRequest('ava-lee'), response);
  assert.equal(response.statusCode, 200);
  assert.equal(response.body, shell);
});

test('dynamic values are HTML escaped and only public fields are emitted', async () => {
  const handler = createProfileHandler({
    apiBaseUrl: 'https://backend.example/api',
    readShell: async () => shell,
    fetchImpl: async () => ({ ok: true, json: async () => ({ success: true, therapist: { slug: 'ava-lee', name: '<script>alert("x")</script>', bio: 'Care & "support" <today>', profileImage: 'https://images.example/a.jpg', email: 'private@example.com', password: 'secret', clients: [{ name: 'Private Client' }] } }) }),
  });
  const response = mockResponse();
  await handler(makeRequest('ava-lee'), response);
  assert.match(response.body, /&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt;/);
  assert.match(response.body, /Care &amp; &quot;support&quot; &lt;today&gt;/);
  assert.doesNotMatch(response.body, /private@example\.com|secret|Private Client/);
});

test('only absolute HTTPS profile images are accepted', () => {
  for (const image of ['http://images.example/a.jpg', '//images.example/a.jpg', 'javascript:alert(1)', 'https://user:pass@images.example/a.jpg', 'not a url']) {
    const html = injectMetadata(shell, { name: 'Ava Lee', slug: 'ava-lee', profileImage: image }, 'ava-lee');
    assert.match(html, /og:image" content="https:\/\/unfazed-flame-zeta\.vercel\.app\/unfazed-profile-share\.png/);
  }
  const valid = injectMetadata(shell, { name: 'Ava Lee', slug: 'ava-lee', profileImage: 'https://images.example/a.jpg' }, 'ava-lee');
  assert.match(valid, /og:image" content="https:\/\/images\.example\/a\.jpg/);
});

test('Vercel slug rewrite excludes existing routes, API paths, and assets', async () => {
  const config = JSON.parse(await (await import('node:fs/promises')).readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  const route = compileVercelSource(config.rewrites[0].source).pattern;
  for (const pathname of ['/api', '/api/therapists/ava', '/dashboard', '/dashboard/profile', '/login', '/register', '/intake', '/intake/token', '/client-chat', '/assets/index.js', '/favicon.ico', '/robots.txt', '/']) {
    assert.equal(route.test(pathname), false, `${pathname} must not be intercepted`);
  }
  for (const slug of ['/ava-lee', '/therapist-2']) assert.equal(route.test(slug), true, `${slug} must reach profile function`);
  assert.equal(isPublicSlug('dashboard'), false);
  assert.equal(isPublicSlug('ava-lee'), true);
});

test('Vercel slug path parameter passes the slug to the function query', async () => {
  const config = JSON.parse(await (await import('node:fs/promises')).readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  const rewrite = applyVercelRewrite(config.rewrites[0], '/karna');
  assert.ok(rewrite, 'the public production path must match the profile rewrite');
  const { match, destination } = rewrite;
  assert.equal(match[1], 'karna');
  assert.equal(destination, '/api/profile?slug=karna');

  const requestedUrls = [];
  const handler = createProfileHandler({
    apiBaseUrl: 'https://backend.example/api',
    readShell: async () => shell,
    fetchImpl: async (url) => {
      requestedUrls.push(String(url));
      return { ok: true, json: async () => ({ success: true, therapist: { slug: 'karna', name: 'Karna' } }) };
    },
  });
  const response = mockResponse();
  const rewrittenUrl = new URL(destination, 'https://unfazed-flame-zeta.vercel.app');
  await handler({ method: 'GET', query: Object.fromEntries(rewrittenUrl.searchParams) }, response);

  assert.equal(response.statusCode, 200);
  assert.deepEqual(requestedUrls, ['https://backend.example/api/therapists/karna']);
  assert.match(response.body, /og:title" content="Karna \| Therapist on Unfazed/);
});

test('GET /karna with Twitterbot returns the same therapist metadata as the direct function URL', async () => {
  const config = JSON.parse(await (await import('node:fs/promises')).readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  const handler = createProfileHandler({
    apiBaseUrl: 'https://backend.example/api',
    readShell: async () => shell,
    fetchImpl: async () => ({ status: 200, ok: true, json: async () => ({ success: true, therapist: { slug: 'karna', name: 'Karna', bio: 'A public profile for Karna.' } }) }),
  });
  const server = createServer(async (req, res) => {
    const incoming = new URL(req.url, 'http://localhost');
    const rewrite = config.rewrites.map((rule) => ({ rule, result: applyVercelRewrite(rule, incoming.pathname) })).find(({ result }) => result);
    if (rewrite) {
      const rewritten = new URL(rewrite.result.destination, 'http://localhost');
      if (rewritten.pathname === '/api/profile') {
        await handler({ method: req.method, query: Object.fromEntries(rewritten.searchParams) }, res);
        return;
      }
      if (rewritten.pathname === '/index.html') {
        res.statusCode = 200;
        res.end(shell);
        return;
      }
    }
    if (incoming.pathname === '/api/profile') {
      await handler({ method: req.method, query: Object.fromEntries(incoming.searchParams) }, res);
      return;
    }
    res.statusCode = 404;
    res.end('Not found');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const profileResponse = await fetch(`${origin}/karna`, { headers: { 'user-agent': 'Twitterbot' } });
    const profileHtml = await profileResponse.text();
    const directResponse = await fetch(`${origin}/api/profile?slug=karna`, { headers: { 'user-agent': 'Twitterbot' } });
    const directHtml = await directResponse.text();

    assert.equal(profileResponse.status, 200);
    assert.equal(directResponse.status, 200);
    assert.equal(profileHtml, directHtml);
    assert.ok(profileHtml.includes('og:title" content="Karna | Therapist on Unfazed"'));
    assert.ok(profileHtml.includes('og:description" content="A public profile for Karna."'));
    assert.ok(profileHtml.includes('twitter:title" content="Karna | Therapist on Unfazed"'));

    for (const pathname of ['/dashboard', '/login', '/register', '/intake', '/client-chat', '/assets/index.js']) {
      const response = await fetch(`${origin}${pathname}`);
      assert.equal(response.status, 200, `${pathname} should continue through SPA fallback`);
      assert.equal(await response.text(), shell, `${pathname} should not receive therapist metadata`);
    }
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test('invalid and non-GET function requests are rejected', async () => {
  const handler = createProfileHandler({ readShell: async () => shell });
  const invalid = mockResponse();
  await handler(makeRequest('bad/slug'), invalid);
  assert.equal(invalid.statusCode, 404);
  const method = mockResponse();
  await handler(makeRequest('ava-lee', 'POST'), method);
  assert.equal(method.statusCode, 405);
});

test('raw HTTP response includes metadata before the client app script executes', async () => {
  const handler = createProfileHandler({
    apiBaseUrl: 'https://backend.example/api',
    readShell: async () => shell,
    fetchImpl: async () => ({ ok: true, json: async () => ({ success: true, therapist: { name: 'Ava Lee', slug: 'ava-lee', bio: 'A public therapist bio.', profileImage: 'https://images.example/ava.jpg' } }) }),
  });
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    handler({ method: req.method, query: { slug: url.searchParams.get('slug') } }, res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/?slug=ava-lee`);
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.match(html, /og:title" content="Ava Lee \| Therapist on Unfazed/);
    assert.match(html, /twitter:card" content="summary_large_image/);
    assert.ok(html.indexOf('og:title') < html.indexOf('<script type="module"'), 'metadata precedes the React entry script');
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
