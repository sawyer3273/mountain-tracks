<script setup>
// Шапка лендинга: после прокрутки получает тёмный фон (.nav.stuck).
// Scroll-обработчик переписан из design/landing/app.js: кадр считается один раз
// на requestAnimationFrame, слушатель снимается при уходе со страницы
const stuck = ref(false)
let frame = 0

function updateStuck() {
  frame = 0
  stuck.value = window.scrollY > 40
}

function onScroll() {
  if (frame) return

  frame = window.requestAnimationFrame(updateStuck)
}

onMounted(() => {
  window.addEventListener('scroll', onScroll, { passive: true })
  updateStuck()
})

onBeforeUnmount(() => {
  window.removeEventListener('scroll', onScroll)
  if (frame) window.cancelAnimationFrame(frame)
})
</script>

<template>
  <header class="nav" :class="{ stuck }">
    <a href="#top" class="nav-logo" aria-label="Трекаем.ру">
      <img src="/brand/icon.svg" alt="" class="lg-i" />
    </a>
    <nav class="nav-links">
      <a href="#how">Как это работает</a>
      <a href="#routes">Маршруты</a>
      <a href="#community">Сообщество</a>
    </nav>
    <NuxtLink to="/map" class="btn btn-sm">На карту</NuxtLink>
  </header>

  <section class="hero">
    <img
      class="hero-img"
      src="/landing/hero.jpg"
      alt="Фотограф с рюкзаком на гребне в рассветных горах"
      fetchpriority="high"
    />
    <div class="hero-shade"></div>
    <div class="hero-inner">
      <p class="eyebrow">Социальная сеть для походников</p>
      <h1>Исследуй. Снимай.<br /><span class="accent">Сохраняй на карте.</span></h1>
      <p class="lead">
        Загрузи трек и фото, а Трекаем.ру соберёт из них один поход: линию на карте, кадры в местах
        съёмки и твой рассказ.
      </p>
      <div class="cta-row">
        <NuxtLink to="/map" class="btn">На карту</NuxtLink>
        <a href="#how" class="btn btn-ghost">Как это работает</a>
      </div>
    </div>
    <svg
      class="hero-route"
      viewBox="0 0 1440 200"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path
        d="M-20 170 C 200 150 330 175 520 150 S 800 110 980 128 S 1260 160 1460 100"
        fill="none"
        stroke="#DDF45A"
        stroke-width="4"
        stroke-linecap="round"
        stroke-dasharray="12 12"
        vector-effect="non-scaling-stroke"
      />
    </svg>
    <span class="hp hp1"></span><span class="hp hp2"></span>
    <span class="hp-pin">
      <svg
        class="ic"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21Z" />
        <circle cx="12" cy="9.5" r="2.6" />
      </svg>
    </span>
  </section>
</template>

<style scoped>
/* nav */
.nav {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 14px max(24px, calc((100vw - 1180px) / 2 + 24px));
  transition: background 0.3s, box-shadow 0.3s;
}

.nav.stuck {
  background: rgba(20, 36, 58, 0.94);
  backdrop-filter: blur(12px);
  box-shadow: 0 1px 0 rgba(201, 213, 226, 0.15);
}

.nav-logo {
  display: inline-flex;
  align-items: center;
  gap: 12px;
  text-decoration: none;
  color: #fff;
}

.nav-links {
  display: flex;
  gap: 34px;
}

.nav-links a {
  color: #fff;
  text-decoration: none;
  font: 600 14px var(--f);
  opacity: 0.92;
}

.nav-links a:hover {
  color: var(--lime);
}

/* hero */
.hero {
  position: relative;
  min-height: 640px;
  display: flex;
  align-items: center;
  color: #fff;
  overflow: hidden;
  background: var(--night);
}

.hero-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: 70% 30%;
}

.hero-shade {
  position: absolute;
  inset: 0;
  background: linear-gradient(
      90deg,
      rgba(20, 36, 58, 0.95) 0%,
      rgba(20, 36, 58, 0.7) 38%,
      rgba(20, 36, 58, 0) 72%
    ),
    linear-gradient(0deg, rgba(20, 36, 58, 0.7) 0%, rgba(20, 36, 58, 0) 40%);
}

.hero-inner {
  position: relative;
  max-width: 1180px;
  width: 100%;
  margin: 0 auto;
  padding: 130px 24px 150px;
}

.hero h1 {
  font-size: clamp(40px, 6vw, 84px);
  max-width: 9.5em;
}

.hero .lead {
  font-size: clamp(16px, 1.4vw, 19px);
  max-width: 29em;
  margin: 24px 0 32px;
  color: rgba(244, 242, 235, 0.92);
}

.cta-row {
  display: flex;
  gap: 14px;
  flex-wrap: wrap;
}

.hero-route {
  position: absolute;
  left: 0;
  bottom: 0;
  width: 100%;
  height: 150px;
}

.hp {
  position: absolute;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: var(--coral);
  border: 3px solid #fff;
}

.hp1 {
  left: 33%;
  bottom: 48px;
}

.hp2 {
  left: 62%;
  bottom: 44px;
}

.hp-pin {
  position: absolute;
  left: 49%;
  bottom: 80px;
  width: 46px;
  height: 46px;
  color: var(--lime);
}

.hp-pin svg {
  width: 100%;
  height: 100%;
  fill: var(--lime);
  stroke: var(--night);
  stroke-width: 1.2;
}

@media (max-width: 1000px) {
  .nav-links {
    display: none;
  }
}

@media (max-width: 640px) {
  .hero {
    min-height: 620px;
  }

  .hero-shade {
    background: linear-gradient(
      0deg,
      rgba(20, 36, 58, 0.95) 0%,
      rgba(20, 36, 58, 0.7) 55%,
      rgba(20, 36, 58, 0.3) 100%
    );
  }

  .hero-img {
    object-position: 90% center;
  }

  .hero-inner {
    padding: 110px 20px 140px;
  }

  .nav .btn {
    width: auto;
  }

  .hp-pin {
    left: 45%;
  }
}
</style>
