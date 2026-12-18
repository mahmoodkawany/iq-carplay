/** Iraqi cities the app offers for prayer times and the car's weather (no location permission). */
export interface City {
  id: string;
  ar: string;
  ku: string;
  en: string;
  lat: number;
  lng: number;
}

export const IRAQ_CITIES: City[] = [
  { id: 'baghdad', ar: 'بغداد', ku: 'بەغدا', en: 'Baghdad', lat: 33.3152, lng: 44.3661 },
  { id: 'erbil', ar: 'أربيل', ku: 'هەولێر', en: 'Erbil', lat: 36.1911, lng: 44.0092 },
  { id: 'sulaymaniyah', ar: 'السليمانية', ku: 'سلێمانی', en: 'Sulaymaniyah', lat: 35.5613, lng: 45.4378 },
  { id: 'kirkuk', ar: 'كركوك', ku: 'کەرکووک', en: 'Kirkuk', lat: 35.4681, lng: 44.3922 },
  { id: 'duhok', ar: 'دهوك', ku: 'دهۆک', en: 'Duhok', lat: 36.8669, lng: 42.9503 },
  { id: 'mosul', ar: 'الموصل', ku: 'مووسڵ', en: 'Mosul', lat: 36.3489, lng: 43.1577 },
  { id: 'basra', ar: 'البصرة', ku: 'بەسرە', en: 'Basra', lat: 30.5085, lng: 47.7804 },
  { id: 'najaf', ar: 'النجف', ku: 'نەجەف', en: 'Najaf', lat: 32.0259, lng: 44.3462 },
  { id: 'karbala', ar: 'كربلاء', ku: 'کەربەلا', en: 'Karbala', lat: 32.616, lng: 44.0249 },
  { id: 'hillah', ar: 'الحلة', ku: 'حیللە', en: 'Hillah', lat: 32.4637, lng: 44.4199 },
  { id: 'nasiriyah', ar: 'الناصرية', ku: 'ناسریە', en: 'Nasiriyah', lat: 31.0439, lng: 46.2575 },
  { id: 'amarah', ar: 'العمارة', ku: 'عەمارە', en: 'Amarah', lat: 31.8356, lng: 47.144 },
  { id: 'diwaniyah', ar: 'الديوانية', ku: 'دیوانیە', en: 'Diwaniyah', lat: 31.9929, lng: 44.9255 },
  { id: 'kut', ar: 'الكوت', ku: 'کووت', en: 'Kut', lat: 32.5128, lng: 45.8182 },
  { id: 'samawah', ar: 'السماوة', ku: 'سەماوە', en: 'Samawah', lat: 31.3099, lng: 45.2803 },
  { id: 'baqubah', ar: 'بعقوبة', ku: 'بەعقووبە', en: 'Baqubah', lat: 33.7476, lng: 44.643 },
  { id: 'tikrit', ar: 'تكريت', ku: 'تکریت', en: 'Tikrit', lat: 34.6071, lng: 43.6782 },
  { id: 'samarra', ar: 'سامراء', ku: 'سامەڕا', en: 'Samarra', lat: 34.1959, lng: 43.8857 },
  { id: 'ramadi', ar: 'الرمادي', ku: 'ڕومادی', en: 'Ramadi', lat: 33.4206, lng: 43.3078 },
  { id: 'fallujah', ar: 'الفلوجة', ku: 'فەلووجە', en: 'Fallujah', lat: 33.35, lng: 43.7833 },
  { id: 'halabja', ar: 'حلبجة', ku: 'هەڵەبجە', en: 'Halabja', lat: 35.1778, lng: 45.9861 },
  { id: 'zakho', ar: 'زاخو', ku: 'زاخۆ', en: 'Zakho', lat: 37.1436, lng: 42.6819 },
  { id: 'khanaqin', ar: 'خانقين', ku: 'خانەقین', en: 'Khanaqin', lat: 34.348, lng: 45.391 },
];

export function iraqCity(id: string | null | undefined): City | null {
  return IRAQ_CITIES.find((c) => c.id === id) ?? null;
}
