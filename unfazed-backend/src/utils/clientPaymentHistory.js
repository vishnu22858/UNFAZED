function serializeClientPayments(payments) {
  return payments.map((payment) => {
    const invoiceAvailable = payment.status === 'captured' && Boolean(payment.invoice_reference);
    const packageInfo = payment.package_id && typeof payment.package_id === 'object'
      ? { name: payment.package_id.name, sessionsCount: payment.package_id.sessions_count }
      : null;
    const sessionInfo = payment.session_id && typeof payment.session_id === 'object'
      ? {
          startAtUtc: payment.session_id.start_at_utc,
          durationMinutes: payment.session_id.duration_minutes,
          status: payment.session_id.status,
        }
      : null;

    return {
      id: String(payment._id),
      date: payment.paid_at || payment.createdAt || null,
      amountPaise: payment.gross_amount_paise,
      currency: payment.currency,
      status: payment.status,
      type: payment.type,
      description: (payment.type === 'package' && packageInfo?.name) || payment.description || (payment.type === 'package' ? 'Session package' : 'Individual session'),
      session: sessionInfo,
      package: packageInfo,
      invoiceId: invoiceAvailable ? String(payment._id) : null,
      invoiceReference: invoiceAvailable ? payment.invoice_reference : null,
    };
  });
}

module.exports = { serializeClientPayments };
