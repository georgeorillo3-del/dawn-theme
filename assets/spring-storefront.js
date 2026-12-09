(() => {
  class SpringCountdown extends HTMLElement {
    connectedCallback() {
      this.units = this.querySelector('[data-countdown-units]');
      this.expired = this.querySelector('[data-expired]');
      this.values = this.querySelectorAll('[data-countdown-number]');
      this.digits = this.querySelectorAll('[data-countdown-digits]');
      const { date, time, offset } = this.dataset;
      const dateTime = `${date}T${time}`;
      const localClock = Date.parse(`${dateTime}:00Z`);
      this.target = Date.parse(`${dateTime}:00${offset}`);

      if (
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(dateTime) ||
        !/^[+-]\d{2}:[0-5]\d$/.test(offset) ||
        !Number.isFinite(this.target) ||
        !Number.isFinite(localClock) ||
        new Date(localClock).toISOString().slice(0, 16) !== dateTime
      ) {
        this.querySelector('[data-invalid]')?.removeAttribute('hidden');
        return;
      }

      this.tick();
    }

    disconnectedCallback() {
      clearTimeout(this.timer);
    }

    tick() {
      const remaining = this.target - Date.now();
      this.units.hidden = remaining <= 0;
      this.expired.hidden = remaining > 0;
      if (remaining <= 0) return;

      const seconds = Math.ceil(remaining / 1000);
      const readings = [Math.floor(seconds / 86400), Math.floor((seconds % 86400) / 3600), seconds % 60];
      this.values.forEach((value, index) => {
        const text = String(readings[index]).padStart(2, '0');
        if (value.textContent === text && this.digits[index].childElementCount) return;
        value.textContent = text;
        const digits = Array.from(text, (character) => {
          const digit = document.createElement('span');
          digit.textContent = character;
          return digit;
        });
        this.digits[index].replaceChildren(...digits);
      });
      this.timer = setTimeout(() => this.tick(), remaining % 1000 || 1000);
    }
  }

  class SpringSignup extends HTMLElement {
    connectedCallback() {
      // Preserve Shopify's submit handler, challenge and server-side consent flow.
      const form = this.querySelector('form');
      const email = form.querySelector('input[type=email]');
      const error = form.querySelector('[data-signup-error]');
      const status = form.querySelector('[data-signup-status]');
      this.listeners = new AbortController();
      const { signal } = this.listeners;
      email.addEventListener('invalid', () => {
        email.setAttribute('aria-invalid', 'true');
        error.textContent = email.validationMessage;
        status.textContent = '';
      }, { signal });
      email.addEventListener('input', () => {
        email.removeAttribute('aria-invalid');
        error.textContent = '';
        status.textContent = '';
      }, { signal });
      form.addEventListener('submit', () => {
        status.textContent = 'Complete verification if prompted.';
      }, { capture: true, signal });
      window.addEventListener('pageshow', (event) => {
        if (event.persisted) status.textContent = '';
      }, { signal });
    }

    disconnectedCallback() {
      this.listeners.abort();
    }
  }

  const headerSection = 'cart-icon-bubble';
  let cartQueue = Promise.resolve();
  const pendingCarts = new WeakMap();

  // The cards can be ready before Dawn's deferred cart script has upgraded its element.
  function cartSections(cart) {
    if (cart?.getSectionsToRender) return cart.getSectionsToRender().map(({ id }) => id);
    if (cart?.localName === 'cart-drawer') return ['cart-drawer', headerSection];
    if (cart?.localName === 'cart-notification') {
      return ['cart-notification-product', 'cart-notification-button', headerSection];
    }
    return [headerSection];
  }

  function showCart(cart, state, button) {
    cart.setActiveElement(button);
    cart.renderContents(state);
    cart.classList.remove('is-empty');
  }

  function renderHeader(html) {
    const target = document.getElementById(headerSection);
    const markup = new DOMParser().parseFromString(html, 'text/html').querySelector('.shopify-section');
    if (target && markup) target.innerHTML = markup.innerHTML;
  }

  async function refreshMissingSections(cartState, sections, page) {
    const missing = sections.filter((id) => !cartState.sections?.[id]);
    if (!missing.length) return;

    const url = new URL(page, window.location.origin);
    url.searchParams.set('sections', missing.join(','));
    const response = await fetch(url, { headers: { Accept: 'application/json' } });
    if (response.ok) cartState.sections = { ...cartState.sections, ...(await response.json()) };
  }

  async function refreshCartCount(root) {
    const icon = document.getElementById(headerSection);
    if (!icon) return;
    const response = await fetch(`${root}cart.js`, { headers: { Accept: 'application/json' } });
    if (!response.ok) return;

    const { item_count: count } = await response.json();
    let bubble = icon.querySelector('.cart-count-bubble');
    if (!bubble) {
      bubble = document.createElement('div');
      bubble.className = 'cart-count-bubble';
      icon.append(bubble);
    }

    const number = document.createElement('span');
    number.setAttribute('aria-hidden', 'true');
    number.textContent = count < 100 ? count : '';
    const label = document.createElement('span');
    label.className = 'visually-hidden';
    label.textContent = `${count} ${count === 1 ? 'item' : 'items'}`;
    bubble.replaceChildren(number, label);
  }

  async function renderCart(cart, state, sections, page, root, button) {
    try {
      await refreshMissingSections(state, sections, page);
    } catch {
      // The item has already been added. Use the sections that were returned.
    }

    if (cart) pendingCarts.delete(cart);
    if (cart && sections.every((id) => state.sections?.[id])) {
      if (!customElements.get(cart.localName)) {
        renderHeader(state.sections[headerSection]);
        pendingCarts.set(cart, state);
        customElements.whenDefined(cart.localName).then(() => {
          // Only the newest response may open the cart after several quick adds.
          if (!cart.isConnected || pendingCarts.get(cart) !== state) return;
          pendingCarts.delete(cart);
          showCart(cart, state, button);
        });
        return true;
      }
      try {
        showCart(cart, state, button);
        return true;
      } catch {
        // Recover the header even if the cart extension returned unexpected markup.
      }
    }

    if (state.sections?.[headerSection]) {
      renderHeader(state.sections[headerSection]);
    } else {
      await refreshCartCount(root).catch(() => {});
    }
    return !cart;
  }

  class ProductMiniature extends HTMLElement {
    connectedCallback() {
      this.form = this.querySelector('[data-miniature-form]');
      this.variantId = this.form.elements.id;
      this.button = this.form.querySelector('button');
      if (document.querySelector('cart-drawer')) this.button.setAttribute('aria-haspopup', 'dialog');
      this.spinner = this.querySelector('.miniature__spinner');
      this.swatches = this.querySelector('[data-swatches]');
      this.image = this.querySelector('img.miniature__image');
      this.links = this.querySelectorAll('[data-variant-link]');
      this.price = this.querySelector('[data-current-price]');
      this.compareAt = this.querySelector('[data-compare-price]');
      this.soldOut = this.querySelector('[data-sold-out]');
      this.status = this.querySelector('[data-cart-status]');
      this.listeners?.abort();
      this.listeners = new AbortController();
      const { signal } = this.listeners;
      this.form.addEventListener('submit', (event) => this.addToBag(event), { signal });

      if (this.swatches) {
        this.swatches.querySelectorAll('label[data-color]').forEach((label) => {
          const color = label.dataset.color.replaceAll('-', '');
          if (label.querySelector('.miniature__swatch-fill') && CSS.supports('color', color) &&
              !getComputedStyle(label).getPropertyValue('--miniature-swatch').trim()) {
            label.style.setProperty('--miniature-swatch', color);
          }
        });
        const checked = this.swatches.querySelector('input:checked');
        if (checked) this.selectVariant(checked);
        this.swatches.hidden = false;
        this.swatches.addEventListener('change', (event) => this.selectVariant(event.target), { signal });
      }
    }

    disconnectedCallback() {
      this.listeners?.abort();
    }

    selectVariant(option) {
      const { url, image, srcset, alt, price, compare, available } = option.dataset;
      this.variantId.value = option.value;
      this.links.forEach((link) => { link.href = url; });

      if (this.image && image) {
        this.image.alt = alt;
        this.image.srcset = srcset;
        this.image.src = image;
      }

      this.price.textContent = price;
      this.compareAt.querySelector('s').textContent = compare || '';
      this.compareAt.hidden = !compare;
      this.button.disabled = available !== 'true';
      this.button.setAttribute('aria-label', this.button.disabled ? this.dataset.unavailableLabel : this.dataset.addLabel);
      this.soldOut.hidden = !this.button.disabled;
      this.announce('');
    }

    announce(message, error = false) {
      this.status.dataset.error = error;
      this.status.textContent = message;
    }

    async addToBag(event) {
      event.preventDefault();
      if (this.pending || this.button.disabled) return;

      this.pending = true;
      this.button.setAttribute('aria-busy', 'true');
      this.button.setAttribute('aria-disabled', 'true');
      this.spinner.hidden = false;
      if (this.swatches) this.swatches.disabled = true;
      this.announce('Adding to bag…');

      const data = new FormData(this.form);
      const add = cartQueue.then(() => this.submit(data));
      cartQueue = add.catch(() => {});

      try {
        const synced = await add;
        this.announce(synced ? 'Added to bag.' : 'Added to bag. Refresh to see the updated bag.');
      } catch (error) {
        this.announce(error.message || 'Could not add this item. Please try again.', true);
      } finally {
        this.pending = false;
        this.button.removeAttribute('aria-busy');
        this.button.removeAttribute('aria-disabled');
        this.spinner.hidden = true;
        if (this.swatches) this.swatches.disabled = false;
      }
    }

    async submit(data) {
      const root = window.Shopify?.routes?.root || '/';
      const cart = document.querySelector('cart-notification, cart-drawer');
      const sections = cartSections(cart);
      const page = window.location.pathname;
      data.set('sections', sections.join(','));
      data.set('sections_url', page);

      let response;
      let state;
      try {
        response = await fetch(`${root}cart/add.js`, {
          method: 'POST',
          headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
          body: data,
        });
        state = await response.json();
      } catch {
        throw new Error('Could not confirm the item was added. Check your bag and try again.');
      }
      if (!response.ok || state.status) {
        const message = typeof state.description === 'string' ? state.description : state.message;
        throw new Error(message || 'Could not add this item. Please try again.');
      }

      const synced = await renderCart(cart, state, sections, page, root, this.button);
      if (typeof publish === 'function' && typeof PUB_SUB_EVENTS !== 'undefined') {
        publish(PUB_SUB_EVENTS.cartUpdate, {
          source: 'product-miniature',
          drawerRendered: synced && cart?.localName === 'cart-drawer',
          productVariantId: data.get('id'),
          cartData: state,
        }).catch(() => {});
      }
      return synced;
    }
  }

  customElements.define('spring-countdown', SpringCountdown);
  customElements.define('spring-signup', SpringSignup);
  customElements.define('product-miniature', ProductMiniature);
})();
