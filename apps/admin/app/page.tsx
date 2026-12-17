export default function Home() {
  return (
    <main style={{ padding: 48, maxWidth: 720, margin: '0 auto', lineHeight: 1.8 }}>
      <h1 style={{ margin: 0 }}>IQ CarPlay</h1>
      <p style={{ margin: '4px 0 0', letterSpacing: 2, opacity: 0.8 }}>SMART AUTOMOTIVE EXPERIENCE</p>
      <p style={{ margin: '4px 0 24px', opacity: 0.8 }}>كلشي تحتاجه بطريقك</p>
      <p>خادم الترخيص يعمل. واجهة لوحة التحكم (/admin) تُبنى في المرحلة الثانية.</p>
      <p style={{ opacity: 0.7 }}>
        فحص الحالة: <code>/api/v1/health</code>
      </p>
    </main>
  );
}
