<script setup>
// Телефон с треком оживает, когда блок появляется на экране (порог 0.35, как
// в design/landing/app.js): у линии трека рисуется путь, затем появляются кадры.
// При отключённой анимации показываем сразу финальное состояние
const phone = ref(null)
const phoneGo = ref(false)
let phoneObserver = null

onMounted(() => {
  const el = phone.value

  if (!el) return

  const reduceMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches

  if (reduceMotion || typeof IntersectionObserver === 'undefined') {
    phoneGo.value = true

    return
  }

  phoneObserver = new IntersectionObserver(
    (entries, observer) => {
      const visible = entries.some((entry) => entry.isIntersecting)

      if (!visible) return

      phoneGo.value = true
      observer.disconnect()
      phoneObserver = null
    },
    { threshold: 0.35 }
  )

  phoneObserver.observe(el)
})

onBeforeUnmount(() => {
  phoneObserver?.disconnect()
})
</script>

<template>
  <section class="app">
    <div class="wrap app-grid">
      <div class="app-text">
        <p class="eyebrow dark rv">Приложение Трекаем.ру</p>
        <h2 class="rv">Маршруты всегда с тобой</h2>
        <p class="lead2 rv">
          Ищи походы на карте, сохраняй интересные маршруты, следи за обновлениями и делись своими.
        </p>
        <div class="stores rv">
          <span class="store">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M16.4 12.6c0-2.4 2-3.5 2-3.6-1.1-1.6-2.8-1.8-3.4-1.8-1.4-.1-2.8.9-3.5.9s-1.8-.8-3-.8c-1.5 0-3 .9-3.8 2.3-1.6 2.8-.4 7 1.2 9.3.8 1.1 1.7 2.4 2.9 2.3 1.2 0 1.6-.7 3-.7s1.8.7 3 .7 2-1.1 2.8-2.2c.9-1.3 1.2-2.5 1.3-2.6-.1 0-2.5-1-2.5-3.8Zm-2.3-6.8c.6-.8 1.1-1.9.9-3-.9 0-2.1.6-2.7 1.4-.6.7-1.1 1.8-1 2.9 1.1.1 2.2-.5 2.8-1.3Z"
              />
            </svg>
            <span><small>Скоро в</small>App Store</span>
          </span>
          <span class="store">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M5 3.5v17a1 1 0 0 0 1.5.9l14-8.5a1 1 0 0 0 0-1.8l-14-8.5A1 1 0 0 0 5 3.5Z"
              />
            </svg>
            <span><small>Скоро в</small>Google Play</span>
          </span>
        </div>
        <p class="demo-note rv">Иллюстрация интерфейса. Маршрут и данные условные.</p>
      </div>
      <div class="phones">
        <div ref="phone" class="phone main" :class="{ go: phoneGo }">
          <div class="phone-notch"></div>
          <div class="screen">
            <svg class="map" viewBox="0 0 320 560" aria-hidden="true">
              <defs>
                <linearGradient id="gtrack" x1="0" y1="1" x2="1" y2="0">
                  <stop offset="0" stop-color="#DDF45A" />
                  <stop offset="1" stop-color="#DDF45A" />
                </linearGradient>
                <clipPath id="c1"><circle cx="82" cy="384" r="19" /></clipPath>
                <clipPath id="c2"><circle cx="196" cy="262" r="19" /></clipPath>
                <clipPath id="c3"><circle cx="118" cy="150" r="19" /></clipPath>
              </defs>
              <rect width="320" height="560" fill="#14243A" />
              <g fill="none" stroke="#C9D5E2" stroke-opacity=".28" stroke-width="1">
                <path d="M-10 90 C60 60 140 120 220 80 S330 70 340 90" />
                <path d="M-10 120 C60 95 140 150 220 112 S330 104 340 122" />
                <path d="M-10 150 C70 130 130 190 210 146 S320 140 340 156" />
                <path d="M-10 300 C50 250 120 330 190 290 S300 240 340 270" />
                <path d="M-10 330 C60 285 120 360 190 322 S300 276 340 300" />
                <path d="M-10 360 C60 320 130 395 200 354 S300 310 340 330" />
                <path d="M-10 480 C60 440 130 500 200 470 S300 440 340 460" />
                <path d="M-10 510 C60 470 130 530 200 500 S300 470 340 490" />
                <path d="M40 220 C70 190 120 200 140 230 S130 290 90 290 S30 260 40 220Z" />
                <path d="M56 232 C80 210 112 216 124 236 S118 276 92 276 S48 256 56 232Z" />
                <path d="M70 244 C86 232 104 236 108 248 S100 264 90 264 S64 256 70 244Z" />
                <path d="M200 380 C240 340 290 360 296 410 S260 470 220 450 S180 410 200 380Z" />
                <path d="M216 392 C244 366 276 378 280 410 S256 452 228 438 S206 410 216 392Z" />
              </g>
              <path
                d="M-10 410 C40 420 80 400 110 430 S190 470 340 440"
                fill="none"
                stroke="#C9D5E2"
                stroke-opacity=".3"
                stroke-width="5"
              />
              <path
                class="track-bg"
                d="M60 470 C70 430 90 400 82 384 C70 350 130 330 150 300 C170 276 190 280 196 262 C204 236 150 210 140 180 C130 160 120 160 118 150 C110 120 150 96 200 70"
                fill="none"
                stroke="#fff"
                stroke-opacity=".08"
                stroke-width="6"
                stroke-linecap="round"
              />
              <path
                class="track"
                d="M60 470 C70 430 90 400 82 384 C70 350 130 330 150 300 C170 276 190 280 196 262 C204 236 150 210 140 180 C130 160 120 160 118 150 C110 120 150 96 200 70"
                fill="none"
                stroke="url(#gtrack)"
                stroke-width="5"
                stroke-linecap="round"
                pathLength="1"
              />
              <g class="pin p1">
                <circle cx="82" cy="384" r="23" fill="#fff" />
                <image
                  href="/landing/photo-forest.jpg"
                  x="53"
                  y="355"
                  width="58"
                  height="58"
                  clip-path="url(#c1)"
                  preserveAspectRatio="xMidYMid slice"
                />
              </g>
              <g class="pin p2">
                <circle cx="196" cy="262" r="23" fill="#fff" />
                <image
                  href="/landing/photo-lake.jpg"
                  x="167"
                  y="233"
                  width="58"
                  height="58"
                  clip-path="url(#c2)"
                  preserveAspectRatio="xMidYMid slice"
                />
              </g>
              <g class="pin p3">
                <circle cx="118" cy="150" r="23" fill="#fff" />
                <image
                  href="/landing/photo-ridge.jpg"
                  x="89"
                  y="121"
                  width="58"
                  height="58"
                  clip-path="url(#c3)"
                  preserveAspectRatio="xMidYMid slice"
                />
              </g>
              <g class="start">
                <circle cx="60" cy="470" r="8" fill="#FF6858" stroke="#fff" stroke-width="3" />
              </g>
              <g class="finish">
                <circle cx="200" cy="70" r="9" fill="#FF6858" stroke="#fff" stroke-width="3" />
              </g>
            </svg>
            <div class="ui-top">
              <span class="ui-search">
                <svg
                  class="ic s"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.8"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="6" />
                  <path d="m20 20-4.2-4.2" />
                </svg>
                Поиск на карте
              </span>
              <span class="ui-toggle"><b>2D</b>3D</span>
            </div>
            <div class="ui-card">
              <b>Гребень на рассвете</b>
              <div class="stats">
                <span>14,2 км</span><span>+860 м</span><span>3 фото</span>
              </div>
              <div class="profile">
                <svg viewBox="0 0 200 30" preserveAspectRatio="none" aria-hidden="true">
                  <path
                    d="M0 28 L20 22 L45 24 L70 14 L100 18 L130 8 L160 12 L200 4"
                    fill="none"
                    stroke="#DDF45A"
                    stroke-width="2"
                  />
                  <circle cx="45" cy="24" r="3" fill="#FF6858" />
                  <circle cx="100" cy="18" r="3" fill="#FF6858" />
                  <circle cx="160" cy="12" r="3" fill="#FF6858" />
                </svg>
              </div>
            </div>
          </div>
        </div>
        <div class="phone second">
          <div class="phone-notch"></div>
          <div class="screen paper">
            <img src="/landing/hero.jpg" alt="" class="p2-img" loading="lazy" />
            <div class="p2-body">
              <b>Гребень на рассвете</b>
              <div class="stats">
                <span>14,2 км</span><span>+860 м</span><span class="tag">Сложный</span>
              </div>
              <div class="tabs">
                <span class="on">Описание</span><span>Фото</span><span>Высота</span>
              </div>
              <svg class="elev" viewBox="0 0 200 70" preserveAspectRatio="none" aria-hidden="true">
                <path
                  d="M0 60 C30 55 40 30 70 36 S110 56 130 30 S170 12 200 8 V70 H0Z"
                  fill="rgba(221,244,90,.35)"
                />
                <path
                  d="M0 60 C30 55 40 30 70 36 S110 56 130 30 S170 12 200 8"
                  fill="none"
                  stroke="#14243A"
                  stroke-width="2"
                />
              </svg>
              <p class="about">
                <b>О маршруте</b>Живописный маршрут по гребню с панорамными видами на горы.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.app {
  padding: 90px 0;
  background: var(--paper) url(/landing/topo-light.svg);
  overflow: hidden;
}

.app-grid {
  display: grid;
  grid-template-columns: 1fr 1.15fr;
  gap: 40px;
  align-items: center;
}

.app h2 {
  font-size: clamp(32px, 4vw, 52px);
  margin-bottom: 18px;
}

.stores {
  display: flex;
  gap: 12px;
  margin-top: 30px;
  flex-wrap: wrap;
}

.store {
  display: inline-flex;
  align-items: center;
  gap: 12px;
  background: var(--night);
  color: #fff;
  border-radius: 999px;
  padding: 12px 24px 12px 20px;
  font: 700 16px/1.1 var(--f);
}

.store svg {
  width: 24px;
  height: 24px;
}

.store small {
  display: block;
  font: 500 10px var(--f);
  opacity: 0.75;
  margin-bottom: 2px;
}

.app .demo-note {
  margin-top: 20px;
  font-size: 13px;
  color: var(--stone);
}

.phones {
  position: relative;
  height: 640px;
  display: flex;
  justify-content: center;
}

.phone {
  background: var(--night);
  border: 2px solid var(--topo);
  border-radius: 44px;
  padding: 10px;
  position: absolute;
  box-shadow: 0 40px 70px -24px rgba(20, 36, 58, 0.6);
}

.phone.main {
  width: 290px;
  height: 590px;
  left: 0;
  top: 0;
  z-index: 2;
}

.phone.second {
  width: 250px;
  height: 510px;
  right: 0;
  top: 90px;
  transform: rotate(5deg);
}

.phone-notch {
  position: absolute;
  top: 18px;
  left: 50%;
  width: 80px;
  height: 20px;
  background: var(--night);
  border-radius: 12px;
  transform: translateX(-50%);
  z-index: 5;
}

.screen {
  position: relative;
  width: 100%;
  height: 100%;
  border-radius: 34px;
  overflow: hidden;
  background: var(--night);
}

.screen.paper {
  background: var(--paper);
}

.map {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.track {
  stroke-dasharray: 1;
  stroke-dashoffset: 1;
  transition: stroke-dashoffset 2s cubic-bezier(0.6, 0, 0.2, 1);
}

.pin,
.start,
.finish {
  opacity: 0;
  transform-box: fill-box;
  transform-origin: center;
  transform: scale(0.3);
  transition: opacity 0.4s, transform 0.5s cubic-bezier(0.3, 1.6, 0.5, 1);
}

.phone.go .track {
  stroke-dashoffset: 0;
}

.phone.go .start,
.phone.go .finish {
  opacity: 1;
  transform: none;
  transition-delay: 0.2s;
}

.phone.go .p1 {
  opacity: 1;
  transform: none;
  transition-delay: 1s;
}

.phone.go .p2 {
  opacity: 1;
  transform: none;
  transition-delay: 1.4s;
}

.phone.go .p3 {
  opacity: 1;
  transform: none;
  transition-delay: 1.8s;
}

.ui-top {
  position: absolute;
  top: 46px;
  left: 12px;
  right: 12px;
  display: flex;
  gap: 6px;
  z-index: 4;
}

.ui-search {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 6px;
  background: var(--paper);
  color: var(--stone);
  font-size: 11px;
  padding: 8px 10px;
  border-radius: 999px;
  white-space: nowrap;
  overflow: hidden;
}

.ui-search .s {
  width: 14px;
  height: 14px;
  flex: none;
}

.ui-toggle {
  background: var(--paper);
  border-radius: 999px;
  font-size: 11px;
  padding: 8px 10px;
  color: var(--stone);
  white-space: nowrap;
}

.ui-toggle b {
  background: var(--lime);
  color: var(--night);
  border-radius: 999px;
  padding: 3px 7px;
  margin-right: 4px;
}

.ui-card {
  position: absolute;
  left: 10px;
  right: 10px;
  bottom: 10px;
  background: var(--paper);
  color: var(--night);
  border-radius: 18px;
  padding: 12px 14px;
}

.ui-card b {
  display: block;
  font: 800 15px var(--f);
  margin-bottom: 6px;
}

.stats {
  display: flex;
  gap: 12px;
  font-size: 11px;
  font-weight: 600;
  align-items: center;
}

.tag {
  background: var(--coral);
  color: var(--night);
  border-radius: 999px;
  padding: 2px 8px;
}

.profile {
  height: 26px;
  margin-top: 6px;
}

.profile svg {
  width: 100%;
  height: 100%;
}

.p2-img {
  width: 100%;
  height: 42%;
  object-fit: cover;
  object-position: 75% 40%;
}

.p2-body {
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.p2-body > b {
  font: 800 17px var(--f);
  letter-spacing: -0.02em;
}

.tabs {
  display: flex;
  gap: 6px;
  font-size: 11px;
  font-weight: 600;
}

.tabs span {
  padding: 5px 10px;
  border-radius: 999px;
  color: var(--stone);
}

.tabs .on {
  background: var(--night);
  color: #fff;
}

.elev {
  width: 100%;
  height: 70px;
}

.about {
  font-size: 11px;
  color: var(--stone);
  line-height: 1.4;
}

.about b {
  display: block;
  color: var(--night);
  font-size: 12px;
  margin-bottom: 2px;
}

@media (max-width: 1000px) {
  .app-grid {
    grid-template-columns: 1fr;
    gap: 36px;
  }

  .phones {
    height: 620px;
  }

  .phone.main {
    left: calc(50% - 280px);
  }

  .phone.second {
    right: calc(50% - 280px);
  }
}

@media (max-width: 640px) {
  .phones {
    height: 600px;
  }

  .phone.main {
    left: 0;
    width: 260px;
    height: 540px;
  }

  .phone.second {
    right: -20px;
    width: 200px;
    height: 420px;
    top: 140px;
  }
}
</style>

