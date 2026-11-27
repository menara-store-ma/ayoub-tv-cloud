# Ayoub TV Cloud (OTA + Streaming Backend)

هذا المستودع يستضيف:
1. **GitHub Pages (`docs/`)**:
   - `app-config.json`: بوابة التحكم عن بُعد، التحديثات الفورية (OTA)، وإيقاف النسخ القديمة via `min_supported_version_code`.
   - `catalog_ota.json`, `ayouba_movies.json`, `ayouba_series.json`: مزامنة الكتالوج والروابط تلقائياً داخل التطبيق بدون تحديث APK.
2. **خادم البث والويب (`web-app/server.mjs` + `api-tools/` + `data/`)**:
   - جاهز للنشر الفوري على Render أو Railway أو أي خادم Docker (`Dockerfile`, `render.yaml`, `railway.json`) يدعم آلاف المستخدمين.
