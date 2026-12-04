/* Configuración de SuperCompara.
   supabaseUrl y supabaseAnonKey están en Supabase → Project Settings → API (o "Connect").
   La clave "anon"/"publishable" es pública por diseño: la seguridad la ponen las reglas (RLS) de schema.sql.
   Si se dejan vacías, la app funciona solo en el dispositivo, sin cuentas. */
window.SC_CONFIG = {
  supabaseUrl: 'https://qvnvjspzksjtfqkfiuod.supabase.co',
  supabaseAnonKey: 'sb_publishable_uZgnxKUjaRbnxSwgxqZ_0A_8T1As6LW',
  freeScans: 3,      // escaneos de ticket gratis al mes (debe coincidir con FREE_SCANS_PER_MONTH del servidor)
  premiumScans: 100  // escaneos al mes con Premium (PREMIUM_SCANS_PER_MONTH)
};
