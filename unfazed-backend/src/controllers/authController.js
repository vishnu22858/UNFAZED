const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const Therapist = require('../models/Therapist');
const { createUniqueSlug } = require('../utils/slug');

function createToken(therapist) {
  if (!process.env.JWT_SECRET) {
    const error = new Error('Authentication is not configured. Set JWT_SECRET in the backend environment.');
    error.status = 503;
    throw error;
  }

  return jwt.sign({ sub: therapist.id }, process.env.JWT_SECRET, { expiresIn: '7d' });
}

function publicTherapist(therapist) {
  return {
    id: therapist.id,
    name: therapist.name,
    email: therapist.email,
    slug: therapist.slug,
    bio: therapist.bio,
    specializations: therapist.specializations,
    languages: therapist.languages,
    profileImage: therapist.profileImage,
    createdAt: therapist.createdAt,
    updatedAt: therapist.updatedAt,
  };
}

async function register(req, res) {
  const { name, email, password } = req.body;
  const normalizedEmail = email.toLowerCase().trim();

  if (await Therapist.exists({ email: normalizedEmail })) {
    return res.status(409).json({ success: false, message: 'An account with this email already exists.', field: 'email' });
  }

  const password_hash = await bcrypt.hash(password, 12);
  const slug = await createUniqueSlug(name, Therapist);

  try {
    const therapist = await Therapist.create({ name: name.trim(), email: normalizedEmail, password_hash, slug });
    return res.status(201).json({
      success: true,
      message: 'Your therapist account has been created.',
      token: createToken(therapist),
      therapist: publicTherapist(therapist),
    });
  } catch (error) {
    if (error.code === 11000 && error.keyPattern?.email) {
      return res.status(409).json({ success: false, message: 'An account with this email already exists.', field: 'email' });
    }
    throw error;
  }
}

async function login(req, res) {
  const { email, password } = req.body;
  const therapist = await Therapist.findOne({ email: email.toLowerCase().trim() }).select('+password_hash');

  if (!therapist || !await bcrypt.compare(password, therapist.password_hash)) {
    return res.status(401).json({ success: false, message: 'Invalid email or password.' });
  }

  return res.json({
    success: true,
    message: 'You are signed in.',
    token: createToken(therapist),
    therapist: publicTherapist(therapist),
  });
}

async function me(req, res) {
  const therapist = await Therapist.findById(req.therapistId);
  if (!therapist) return res.status(401).json({ success: false, message: 'This therapist account no longer exists.' });
  return res.json({ success: true, therapist: publicTherapist(therapist) });
}

module.exports = { register, login, me };
