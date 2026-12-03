// Local stub: captures intent in logs without requiring WhatsApp credentials.
async function send({ to, message }) {
  console.info(`[WhatsApp stub] queued notification (destination configured: ${Boolean(to)}): ${message.slice(0, 160)}`);
  return { status: 'logged' };
}
module.exports = { send };
