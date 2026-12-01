export function validateEnvironment(environment: Record<string, unknown>): Record<string, unknown> {
  const required = ['DATABASE_URL', 'CORS_ORIGINS'];
  for (const key of required)
    if (typeof environment[key] !== 'string' || !environment[key])
      throw new Error(`${key} is required`);
  const port = Number(environment.API_PORT ?? 4000);
  const trackingEnabled = environment.BOXLY_TRACKING_ENABLED ?? 'true';
  if (typeof trackingEnabled !== 'string' || !['true', 'false'].includes(trackingEnabled))
    throw new Error('BOXLY_TRACKING_ENABLED must be true or false');
  const trackingInterval = Number(environment.BOXLY_TRACKING_INTERVAL_SECONDS ?? 300);
  if (!Number.isInteger(trackingInterval) || trackingInterval < 60 || trackingInterval > 86400)
    throw new Error('BOXLY_TRACKING_INTERVAL_SECONDS must be between 60 and 86400');
  if (environment.BOXLY_ENABLED === 'true') {
    if (typeof environment.BOXLY_API_KEY !== 'string' || !environment.BOXLY_API_KEY.trim())
      throw new Error('BOXLY_API_KEY is required when Boxly is enabled');
    if (!['order_total', 'subtotal'].includes(String(environment.BOXLY_COD_MODE)))
      throw new Error('Confirm BOXLY_COD_MODE with Boxly: order_total or subtotal');
  }
  if (!Number.isInteger(port) || port < 1 || port > 65_535)
    throw new Error('API_PORT must be a valid TCP port');
  const delivery = Number(environment.DELIVERY_FEE_MILLIMES ?? 8000);
  if (!Number.isSafeInteger(delivery) || delivery < 0)
    throw new Error('DELIVERY_FEE_MILLIMES must be a non-negative integer');
  return {
    ...environment,
    API_PORT: port,
    DELIVERY_FEE_MILLIMES: delivery,
    BOXLY_TRACKING_ENABLED: trackingEnabled,
    BOXLY_TRACKING_INTERVAL_SECONDS: trackingInterval
  };
}
