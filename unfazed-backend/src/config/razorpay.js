function credentials() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  const testKeys = /^rzp_test_[A-Za-z0-9]+$/.test(keyId || '');
  return { configured: Boolean(testKeys && keySecret), keyId: testKeys && keySecret ? keyId : null, keySecret: testKeys ? keySecret : null };
}
function availability() {
  const value = credentials();
  return value.configured ? { configured: true, keyId: value.keyId, mode: 'test' } : { configured: false, keyId: null, mode: 'test', message: 'Razorpay test credentials are not configured. Add RAZORPAY_KEY_ID (rzp_test_…) and RAZORPAY_KEY_SECRET to the backend environment.' };
}
module.exports = { availability, credentials };
