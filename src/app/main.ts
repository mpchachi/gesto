import '../styles/app.css';
import { helper, helperReadyPromise, isTauri, on, onHelper } from '../platform/bridge';
import { settings } from '../shared/settings';
import { onboarding } from './onboarding';
import { settingsView, type Section } from './settings-view';
import { stopPractice } from './practice';

const root = document.getElementById('app')!;
if (!isTauri) document.body.classList.add('browser');

let disposeOnboarding: (() => void) | null = null;
let view: ReturnType<typeof settingsView> | null = null;

function route(r: string) {
  disposeOnboarding?.();
  disposeOnboarding = null;
  if (r === 'onboarding' || (!settings.get().onboarded && r !== 'settings')) {
    view?.dispose();
    view = null;
    document.body.dataset.mode = 'onboarding';
    disposeOnboarding = onboarding(root, () => route('general'));
    return;
  }
  document.body.dataset.mode = 'settings';
  const map: Record<string, Section> = { settings: 'general', tutorial: 'practice', permissions: 'privacy', about: 'about' };
  const section = (map[r] ?? r) as Section;
  if (!view) view = settingsView(root, section);
  else view.show(section);
}

async function boot() {
  // Accent color: follow the system's, live.
  void helperReadyPromise().then(() =>
    helper('accentColor')
      .then((r) => document.documentElement.style.setProperty('--accent', r.hex))
      .catch(() => {}),
  );
  onHelper('accentColor', (m) => document.documentElement.style.setProperty('--accent', m.hex));

  await on('navigate', (r: string) => route(r));

  // Closing the window ends any practice session, giving the camera back to the overlay.
  await on('main:hidden', () => stopPractice());

  const hash = location.hash.replace('#', '');
  route(hash || (settings.get().onboarded ? 'general' : 'onboarding'));
}

void boot();
