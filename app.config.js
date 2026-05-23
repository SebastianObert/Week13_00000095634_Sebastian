const appJson = require('./app.json');

const googleMapsApiKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY;

module.exports = () => {
  const baseConfig = appJson.expo;
  const androidConfig = googleMapsApiKey
    ? {
        ...(baseConfig.android?.config ?? {}),
        googleMaps: {
          ...(baseConfig.android?.config?.googleMaps ?? {}),
          apiKey: googleMapsApiKey,
        },
      }
    : baseConfig.android?.config;

  return {
    ...baseConfig,
    android: {
      ...baseConfig.android,
      ...(androidConfig ? { config: androidConfig } : {}),
    },
    extra: {
      ...baseConfig.extra,
      googleMapsApiKeyConfigured: Boolean(googleMapsApiKey),
    },
  };
};
