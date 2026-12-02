const Therapist = require('../models/Therapist');
const Availability = require('../models/Availability');
const { createUniqueSlug } = require('../utils/slug');

function profileResponse(therapist) {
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

async function getMyProfile(req, res) {
  const therapist = await Therapist.findById(req.therapistId);
  if (!therapist) return res.status(404).json({ success: false, message: 'Therapist profile not found.' });
  return res.json({ success: true, therapist: profileResponse(therapist) });
}

async function updateMyProfile(req, res) {
  const therapist = await Therapist.findById(req.therapistId);
  if (!therapist) return res.status(404).json({ success: false, message: 'Therapist profile not found.' });

  const { name, bio, specializations, languages } = req.body;
  if (name !== undefined && name.trim() !== therapist.name) {
    therapist.name = name.trim();
    therapist.slug = await createUniqueSlug(therapist.name, Therapist, therapist._id);
  }
  if (bio !== undefined) therapist.bio = bio.trim();
  if (specializations !== undefined) therapist.specializations = specializations.map((item) => item.trim()).filter(Boolean);
  if (languages !== undefined) therapist.languages = languages.map((item) => item.trim()).filter(Boolean);

  await therapist.save();
  return res.json({ success: true, message: 'Profile updated.', therapist: profileResponse(therapist) });
}

async function getPublicProfile(req, res) {
  const therapist = await Therapist.findOne({ slug: req.params.slug })
    .select('name slug bio specializations languages profileImage');

  if (!therapist) return res.status(404).json({ success: false, message: 'Therapist profile not found.' });
  const availability = await Availability.findOne({ therapist_id: therapist._id }).select('timezone session_durations');

  return res.json({
    success: true,
    therapist: {
      name: therapist.name,
      slug: therapist.slug,
      bio: therapist.bio,
      specializations: therapist.specializations,
      languages: therapist.languages,
      profileImage: therapist.profileImage,
      bookingTimezone: availability?.timezone || 'Asia/Kolkata',
      bookingDurations: availability?.session_durations || [],
    },
  });
}

module.exports = { getMyProfile, updateMyProfile, getPublicProfile };
