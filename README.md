# Farm Life + 99 ночей у лісі

Дві ігри, що працюють у браузері без залежностей:

- `index.html` — **Farm Life: Open World**, 2D ферма з відкритим світом (одним файлом).
- `forest/index.html` — **99 ночей у лісі**, 3D-виживання на Three.js (вихідні модулі в `forest/src`, збірка `forest/build.sh`).

## Запуск
`python3 -m http.server` у корені, далі http://localhost:8000/ (ферма) та http://localhost:8000/forest/ (ліс).
Обидві гри — PWA: у браузері на телефоні виберіть «Додати на головний екран», і вони запускатимуться повноекранно та без інтернету.

## Публікація
На GitHub: Settings → Pages → Deploy from branch → потрібна гілка, коренева папка.

## Android-застосунок (APK)
Workflow `.github/workflows/android.yml` збирає APK обох ігор (Capacitor). Після кожного push: вкладка **Actions** → останній запуск → розділ **Artifacts** → завантажити `farm-life-apk` або `99-nights-forest-apk`, розпакувати ZIP і встановити `app-debug.apk` на Android (дозвольте встановлення з невідомих джерел).
