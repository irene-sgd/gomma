(() => {
  const header = document.querySelector('[data-site-header]');
  if (!header) return;

  header.innerHTML = `
  <a class="brand" href="/" aria-label="GØMMA Studio home"><svg width="90" height="14" viewBox="0 0 106 16" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M16.5688 9.00771C16.5548 9.96744 16.3661 10.8723 16.0025 11.7224C15.639 12.5587 15.1217 13.2991 14.4505 13.9434C13.7794 14.5878 12.9614 15.0951 11.9967 15.4653C11.0459 15.8218 9.95528 16 8.72485 16C7.48044 16 6.32691 15.8149 5.26427 15.4447C4.20163 15.0746 3.27182 14.5467 2.47484 13.8612C1.69184 13.162 1.08362 12.3188 0.650169 11.3316C0.216723 10.3445 0 9.23393 0 8C0 6.76607 0.216723 5.65553 0.650169 4.66838C1.0976 3.68123 1.7198 2.8449 2.51678 2.15938C3.31377 1.46015 4.25057 0.92545 5.32719 0.55527C6.40382 0.18509 7.58531 0 8.87166 0C10.4796 0 11.8848 0.260497 13.0873 0.781492C14.3037 1.28878 15.2825 1.988 16.0235 2.87918C16.7646 3.77035 17.219 4.79177 17.3868 5.94345H14.5764C14.4226 5.2168 14.087 4.58612 13.5697 4.05141C13.0663 3.51671 12.4161 3.1054 11.6192 2.81748C10.8222 2.52956 9.89935 2.38561 8.85069 2.38561C7.62026 2.38561 6.55063 2.61183 5.64179 3.06427C4.74693 3.503 4.04783 4.14053 3.54447 4.97686C3.0551 5.8132 2.81041 6.82091 2.81041 8C2.81041 9.17909 3.06209 10.1937 3.56544 11.0437C4.08278 11.8937 4.80985 12.545 5.74666 12.9974C6.68346 13.4499 7.78805 13.6761 9.06042 13.6761C10.2908 13.6761 11.3675 13.4704 12.2903 13.0591C13.2131 12.6478 13.9402 12.0788 14.4715 11.3522C15.0028 10.6118 15.2895 9.75493 15.3314 8.78149L16.5688 9.00771ZM9.60572 10.1799V8.12339H17.5546V15.7121H15.4992L15.1636 9.3162L15.8138 10.1799H9.60572Z" fill="white"/>
      <path d="M34.4231 0H37.2125L22.8249 16H20.0355L34.4231 0ZM28.6135 16C26.8238 16 25.2508 15.6641 23.8945 14.9923C22.5522 14.3205 21.5036 13.3882 20.7486 12.1954C19.9935 10.9889 19.616 9.5904 19.616 8C19.616 6.4096 19.9935 5.018 20.7486 3.82519C21.5036 2.61868 22.5522 1.67952 23.8945 1.00771C25.2508 0.335904 26.8238 0 28.6135 0C29.8999 0 31.0883 0.191945 32.1789 0.575835C33.2835 0.959727 34.2413 1.50814 35.0523 2.22108C35.8632 2.92031 36.4924 3.7635 36.9399 4.75064C37.4013 5.72408 37.632 6.8072 37.632 8C37.632 9.5904 37.2545 10.9889 36.4994 12.1954C35.7444 13.3882 34.6887 14.3205 33.3325 14.9923C31.9762 15.6641 30.4032 16 28.6135 16ZM28.6135 13.5733C29.8859 13.5733 30.9835 13.347 31.9063 12.8946C32.8291 12.4422 33.5422 11.7978 34.0456 10.9614C34.5629 10.1251 34.8216 9.13796 34.8216 8C34.8216 6.86204 34.5629 5.87489 34.0456 5.03856C33.5422 4.20223 32.8291 3.55784 31.9063 3.1054C30.9835 2.65296 29.8859 2.42674 28.6135 2.42674C27.3551 2.42674 26.2575 2.65296 25.3207 3.1054C24.3979 3.55784 23.6848 4.20223 23.1814 5.03856C22.6781 5.87489 22.4264 6.86204 22.4264 8C22.4264 9.13796 22.6781 10.1251 23.1814 10.9614C23.6848 11.7978 24.3979 12.4422 25.3207 12.8946C26.2575 13.347 27.3551 13.5733 28.6135 13.5733Z" fill="white"/>
      <path d="M61.2743 0.287918V15.7121H58.6317V1.11054L59.4916 1.15167L52.172 15.7121H49.2147L41.8951 1.17224L42.755 1.13111V15.7121H40.1124V0.287918H44.349L51.396 14.5398H50.0117L57.0377 0.287918H61.2743Z" fill="white"/>
      <path d="M85.745 0.287918V15.7121H83.1023V1.11054L83.9622 1.15167L76.6426 15.7121H73.6854L66.3657 1.17224L67.2256 1.13111V15.7121H64.583V0.287918H68.8196L75.8666 14.5398H74.4824L81.5084 0.287918H85.745Z" fill="white"/>
      <path d="M91.151 12.1748V9.93316H102.141V12.1748H91.151ZM98.4497 0.287918L106 15.7121H103.043L96.1845 1.3162H97.2542L90.396 15.7121H87.4387L94.9891 0.287918H98.4497Z" fill="white"/>
    </svg></a>
  <nav class="site-nav" aria-label="Main navigation">
    <a href="/pricing/" class="ghost icon-nav-link">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 13 13 20a2 2 0 0 1-3 0l-7-7V4h9l8 6a2 2 0 0 1 0 3Z"/><path d="M7.5 8.5h.01"/></svg>
      <span class="icon-nav-link__label"><span>Pricing</span></span>
    </a>
    <a href="/quote/" class="cta icon-nav-link">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.6-3.4A7.5 7.5 0 1 1 20 11.5Z"/><path d="M9 10h6m-6 3h4"/></svg>
      <span class="icon-nav-link__label"><span>Get quote</span></span>
    </a>
  </nav>
`;
  const current = location.pathname.replace(/(?:index\.html)?$/, '').replace(/\/$/, '');
  for (const link of header.querySelectorAll('nav a')) {
    if (new URL(link.href).pathname.replace(/\/$/, '') === current) {
      link.setAttribute('aria-current', 'page');
    }
  }

  const position = () => Math.max(0, window.scrollY);
  let lastY = position();
  let turningPoint = lastY;
  let direction = 0;
  let height = header.offsetHeight;

  function measureHeader() {
    height = header.offsetHeight;
    document.documentElement.style.setProperty('--site-header-height', `${height}px`);
  }

  measureHeader();
  new ResizeObserver(measureHeader).observe(header);
  header.addEventListener('focusin', () => header.removeAttribute('data-scroll-hidden'));

  window.addEventListener('scroll', () => {
    const y = position();
    const nextDirection = Math.sign(y - lastY);
    if (!nextDirection) return;
    if (nextDirection !== direction) {
      direction = nextDirection;
      turningPoint = lastY;
    }
    lastY = y;

    if (y <= height) {
      header.removeAttribute('data-scroll-hidden');
    } else if (Math.abs(y - turningPoint) >= 8) {
      header.toggleAttribute('data-scroll-hidden', direction > 0 && !header.matches(':focus-within'));
    }
  }, { passive: true });
})();
