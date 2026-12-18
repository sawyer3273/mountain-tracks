<template>
  <section class="problem">
    <div class="wrap prob-grid">
      <div class="rv">
        <p class="eyebrow dark">Знакомо?</p>
        <h2>
          Трек лежит в одном месте, фото в другом, а рассказ
          <span class="u">потерялся в чате.</span>
        </h2>
      </div>
      <div class="scatter rv">
        <div class="sc rv">
          <span class="tile">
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
              <path d="M12 3 3 8l9 5 9-5-9-5Z" />
              <path d="m3 13 9 5 9-5" />
              <path d="m3 17.5 9 5 9-5" opacity=".6" />
            </svg>
          </span>
          <b>GPX-файл</b>
          <small>в папке «Загрузки»</small>
        </div>
        <div class="sc rv">
          <span class="tile">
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
              <rect x="3" y="4" width="18" height="16" rx="3" />
              <circle cx="9" cy="10" r="1.8" />
              <path d="m4 18 5-5 4 3 3-3 4 4" />
            </svg>
          </span>
          <b>Фото</b>
          <small>в галерее телефона</small>
        </div>
        <div class="sc rv">
          <span class="tile">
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
              <path d="M21 12a8 8 0 0 1-11.7 7L4 20l1.2-4.6A8 8 0 1 1 21 12Z" />
              <path d="M8.5 12h.01M12 12h.01M15.5 12h.01" />
            </svg>
          </span>
          <b>Рассказ</b>
          <small>в переписке группы</small>
        </div>
        <span class="arrow" aria-hidden="true">
          <svg
            class="ic"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M4 12h15M13 6l6 6-6 6" />
          </svg>
        </span>
        <div class="join-card rv">
          <img src="/brand/icon-dark.svg" alt="" loading="lazy" />
          <small>всё в одном походе</small>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.problem {
  padding: 80px 0 60px;
  background: var(--paper) url(/landing/topo-light.svg);
}

.prob-grid {
  display: grid;
  grid-template-columns: 1fr 1.25fr;
  gap: 48px;
  align-items: center;
}

.problem h2 {
  font-size: clamp(28px, 3.2vw, 44px);
}

.scatter {
  display: flex;
  align-items: center;
  gap: 20px;
  border-left: 1px solid var(--topo);
  padding-left: 40px;
}

.sc {
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex: 1;
  min-width: 0;
}

.sc b {
  font-size: 17px;
  margin-top: 10px;
}

.sc small {
  color: var(--stone);
  font-size: 14px;
  line-height: 1.35;
}

.arrow {
  width: 26px;
  flex: none;
  color: var(--night);
}

.arrow svg {
  width: 26px;
  height: 26px;
}

.join-card {
  background: var(--lime);
  border-radius: var(--r);
  padding: 20px 22px;
  flex: 1.1;
  display: flex;
  flex-direction: column;
  gap: 2px;
  position: relative;
  box-shadow: 0 14px 30px -18px rgba(20, 36, 58, 0.6);
}

/* В карточке нужна только горная часть логотипа: полный icon.svg — это
   горизонтальный логотип с названием, поэтому кадрируем его слева */
.join-card img {
  margin-bottom: 6px;
  border-radius: 9px;
  object-fit: cover;
  object-position: left center;
}

.join-card b {
  font-size: 21px;
  letter-spacing: -0.02em;
}

.join-card small {
  font-size: 13px;
  line-height: 1.3;
  font-weight: 500;
}

@media (max-width: 1000px) {
  .prob-grid {
    grid-template-columns: 1fr;
    gap: 36px;
  }

  .scatter {
    border-left: 0;
    padding-left: 0;
  }
}

@media (max-width: 640px) {
  .scatter {
    flex-wrap: wrap;
  }

  .sc {
    flex: 1 1 28%;
  }

  .arrow {
    display: none;
  }

  .join-card {
    flex: 1 1 100%;
  }
}
</style>
