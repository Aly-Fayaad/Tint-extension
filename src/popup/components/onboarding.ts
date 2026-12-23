import { ICONS } from './icons';

export function renderOnboarding(container: HTMLElement, onStart: () => void): void {
  container.innerHTML = `
    <div class="onboarding">
      <div class="onboard-hero">
        <div class="onboard-logo">${ICONS.logo}</div>
        <h1>Welcome to Tint</h1>
        <p>Recolor any website into a calm, readable palette saved per site.</p>
      </div>

      <ol class="onboard-steps">
        <li>
          <span class="onboard-icon">${ICONS.palette}</span>
          <div>
            <strong>1. Pick a preset</strong>
            <span>Choose Midnight, Warm Sepia, Ocean, and more in one click.</span>
          </div>
        </li>
        <li>
          <span class="onboard-icon">${ICONS.sliders}</span>
          <div>
            <strong>2. Tweak colors & contrast</strong>
            <span>Adjust Background, Text, Accent, and readability live.</span>
          </div>
        </li>
        <li>
          <span class="onboard-icon">${ICONS.sparkle}</span>
          <div>
            <strong>3. Done — saved per site</strong>
            <span>Press <kbd>Alt+Shift+D</kbd> anytime to toggle Tint on a page.</span>
          </div>
        </li>
      </ol>

      <button type="button" class="primary-btn onboard-cta">Get started</button>
    </div>
  `;

  const cta = container.querySelector('.onboard-cta') as HTMLButtonElement;
  cta.addEventListener('click', onStart);
}
