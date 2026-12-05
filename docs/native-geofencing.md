# Geofencing nativo (no implementado en este MVP)

La web **no** garantiza detección GPS ni push cuando la pestaña está cerrada o el SO suspende el navegador.

Para notificaciones automáticas en segundo plano hace falta una app nativa:

## Android

- Google Play Services **Geofencing API**
- Eventos `GEOFENCE_TRANSITION_ENTER` / `EXIT`
- `PendingIntent` → servicio / FCM

## iOS

- **Core Location** + `CLLocationManager`
- `startMonitoring(for: CLCircularRegion)`
- Capacidad de ubicación en background en Info.plist
- Límite de regiones monitoreadas (~20)

Este MVP usa Geolocation API + notificaciones mientras la página cliente está activa, y broadcast al publicar campañas hacia dispositivos ya suscritos (mismo origen / SW).
