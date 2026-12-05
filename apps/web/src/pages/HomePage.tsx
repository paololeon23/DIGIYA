import { Link } from 'react-router-dom';
import { isUsingLocalStore } from '../lib/api';

export function HomePage() {
  const local = isUsingLocalStore();

  return (
    <main className="relative min-h-screen overflow-hidden">
      {/* Full-bleed atmosphere */}
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute -left-24 top-10 h-[28rem] w-[28rem] rounded-full bg-digiya-mint/25 blur-3xl radar-ring" />
        <div className="absolute -right-16 top-32 h-[22rem] w-[22rem] rounded-full bg-digiya-signal/15 blur-3xl" />
        <div className="absolute bottom-0 left-1/3 h-64 w-[40rem] -translate-x-1/2 rounded-full bg-digiya-forest/10 blur-3xl" />
      </div>

      <div className="ui-shell relative flex min-h-screen flex-col">
        <header className="animate-fade flex items-center justify-between py-6">
          <div className="flex items-center gap-2.5">
            <span className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-digiya-ink">
              <span className="absolute h-5 w-5 rounded-full border-2 border-digiya-mint/80" />
              <span className="h-2 w-2 rounded-full bg-digiya-glow" />
            </span>
            <span className="font-display text-2xl text-digiya-ink">DIGIYA</span>
          </div>
          <Link to="/admin" className="ui-btn-secondary text-xs sm:text-sm">
            Entrar al panel
          </Link>
        </header>

        <section className="relative flex flex-1 flex-col justify-center pb-20 pt-6 lg:grid lg:grid-cols-[1.1fr_0.9fr] lg:items-center lg:gap-12">
          <div>
            <p className="animate-rise ui-chip">Proximity marketing</p>
            <h1 className="font-display animate-rise-delay mt-5 max-w-[11ch] text-[clamp(3.4rem,9vw,6.5rem)] leading-[0.92] text-digiya-ink">
              DIGIYA
            </h1>
            <p className="animate-rise-delay mt-5 max-w-md text-lg leading-relaxed text-digiya-mute sm:text-xl">
              Un QR. Un consentimiento. Después, tus campañas llegan solas — por push y por
              geocerca GPS.
            </p>

            <div className="animate-rise-late mt-9 flex flex-wrap gap-3">
              <Link to="/admin" className="ui-btn-primary px-6 py-3.5">
                Abrir administración
              </Link>
              <Link to="/c/cafe-central" className="ui-btn-secondary px-6 py-3.5">
                Probar como cliente
              </Link>
            </div>

            <p className="animate-rise-late mt-8 text-sm text-digiya-mute/80">
              Demo · Café Central · Datos:{' '}
              <span className="font-medium text-digiya-forest">
                {local ? 'LAN compartida (PC + celular WiFi)' : 'Google Sheets'}
              </span>
            </p>
            {local && (
              <p className="animate-rise-late mt-3 max-w-md text-xs leading-relaxed text-digiya-mute/70">
                Genera el QR en el panel y escanéalo con el celular (misma WiFi). No hace falta
                Code.gs para la prueba.
              </p>
            )}
          </div>

          {/* Visual anchor: proximity radar — not a card collage */}
          <div className="animate-rise-late relative mx-auto mt-14 aspect-square w-full max-w-md lg:mt-0">
            <div className="absolute inset-[8%] rounded-full border border-digiya-line/80" />
            <div className="radar-ring absolute inset-[18%] rounded-full border border-digiya-mint/50" />
            <div className="absolute inset-[30%] rounded-full border border-dashed border-digiya-signal/30" />
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="float-slow flex h-28 w-28 flex-col items-center justify-center rounded-[2rem] bg-digiya-ink text-center shadow-[0_30px_60px_-20px_rgba(4,31,24,0.55)]">
                <span className="text-[10px] font-semibold tracking-[0.2em] text-digiya-mint uppercase">
                  Live
                </span>
                <span className="font-display mt-1 text-3xl text-white">1 km</span>
              </div>
            </div>
            <div className="absolute top-[18%] right-[12%] rounded-full bg-white/90 px-3 py-1.5 text-xs font-semibold text-digiya-forest shadow-sm backdrop-blur">
              ENTER
            </div>
            <div className="absolute bottom-[22%] left-[8%] rounded-full bg-white/90 px-3 py-1.5 text-xs font-semibold text-digiya-signal shadow-sm backdrop-blur">
              Push ready
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
