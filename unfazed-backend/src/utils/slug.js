function slugify(value) {
  return String(value)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'therapist';
}

async function createUniqueSlug(name, Therapist, excludeId) {
  const base = slugify(name);

  for (let suffix = 1; suffix <= 100; suffix += 1) {
    const candidate = suffix === 1 ? base : `${base}-${suffix}`;
    const query = { slug: candidate };
    if (excludeId) query._id = { $ne: excludeId };
    if (!await Therapist.exists(query)) return candidate;
  }

  const error = new Error('Could not create a unique profile link. Please try another name.');
  error.status = 409;
  throw error;
}

module.exports = { slugify, createUniqueSlug };
