// Google Analytics 4 for gomma.cc, behind a consent banner (Google Consent Mode v2, basic mode).
// Nothing loads from Google until the visitor accepts: consent defaults to denied, the tag is added only
// after Accept, and Decline leaves the site exactly as it is. The choice is kept in localStorage and can be
// changed from the footer. With no measurement ID set, this file does nothing and shows nothing.
(() => {
  // Site configuration: the GA4 web stream's measurement ID (G-XXXXXXX). Empty switches analytics off.
  const CONFIG = { measurementId: 'G-Q2MPLB98K3' };
  const KEY = 'gomma-analytics-consent';
  const id = CONFIG.measurementId;
  if (!/^G-[A-Z0-9]+$/.test(id)) return;

  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  gtag('consent', 'default', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied' });

  const read = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  const save = (v) => { try { localStorage.setItem(KEY, v); } catch { /* private mode: ask again next visit */ } };

  let loaded = false;
  function grant() {
    gtag('consent', 'update', { analytics_storage: 'granted' });
    if (loaded) return;
    loaded = true;
    const s = document.createElement('script');
    s.async = true;
    s.src = `https://www.googletagmanager.com/gtag/js?id=${id}`;
    document.head.appendChild(s);
    gtag('js', new Date());
    gtag('config', id);
  }
  function deny() {
    gtag('consent', 'update', { analytics_storage: 'denied' });
    // Withdrawing consent removes the cookies Google Analytics set.
    for (const c of document.cookie.split(';')) {
      const name = c.split('=')[0].trim();
      if (name === '_ga' || name.startsWith('_ga_')) {
        for (const domain of ['', `; domain=${location.hostname}`, `; domain=.${location.hostname.replace(/^www\./, '')}`]) {
          document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${domain}`;
        }
      }
    }
  }

  const css = `
.consent{position:fixed;z-index:50;left:16px;right:16px;bottom:16px;margin:0 auto;max-width:560px;display:flex;flex-wrap:wrap;align-items:center;gap:16px;padding:16px;border-radius:8px;background:var(--pair-raised-surface,#252528);color:var(--pair-raised-ink,#fafafa);font:400 14px/1.4 SpotifyMixUI,CircularSp-Arab,CircularSp-Cyrl,"Helvetica Neue",helvetica,arial,"Hiragino Sans",sans-serif}
.consent p{flex:1 1 240px;margin:0}
.consent__actions{display:flex;gap:8px}
.consent button,.consent-settings{font:700 14px/1 SpotifyMixUI,CircularSp-Arab,CircularSp-Cyrl,"Helvetica Neue",helvetica,arial,"Hiragino Sans",sans-serif;cursor:pointer}
.consent button{min-height:32px;padding:4px 16px;border:0;border-radius:9999px;background:#fff;color:#000;transition:transform 33ms}
.consent button:hover{transform:scale(1.04)}
.consent button:active{transform:scale(1);opacity:.7}
.consent button:focus-visible,.consent-settings:focus-visible{outline:3px solid #fff;outline-offset:2px}
.consent-settings{display:inline-block;margin-top:8px;padding:0;border:0;background:none;color:inherit;font-weight:400;text-decoration:underline;text-underline-offset:4px}
@media (prefers-reduced-motion:reduce){.consent button{transition:none}.consent button:hover{transform:none}}`;

  let banner = null;
  function ask() {
    if (banner) return;
    banner = document.createElement('section');
    banner.className = 'consent';
    banner.setAttribute('aria-label', 'Cookies');
    banner.innerHTML = '<p>Can we use Google Analytics cookies to see how people use this site?</p><div class="consent__actions"><button type="button" data-choice="denied">Decline</button><button type="button" data-choice="granted">Accept</button></div>';
    banner.addEventListener('click', (e) => {
      const choice = e.target.closest('button')?.dataset.choice;
      if (!choice) return;
      save(choice);
      if (choice === 'granted') grant(); else deny();
      banner.remove();
      banner = null;
    });
    document.body.appendChild(banner);
  }

  function mount() {
    const style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
    // The way back to the choice lives in the footer.
    const footer = document.querySelector('.site-footer__location') || document.querySelector('.site-footer');
    if (footer) {
      const settings = document.createElement('button');
      settings.type = 'button';
      settings.className = 'consent-settings';
      settings.textContent = 'Cookie settings';
      settings.addEventListener('click', ask);
      footer.appendChild(settings);
    }
    const choice = read();
    if (choice === 'granted') grant();
    else if (choice !== 'denied') ask();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();
