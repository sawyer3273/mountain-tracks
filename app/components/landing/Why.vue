<template>
  <section id="routes" class="why">
    <div class="wrap">
      <p class="eyebrow dark">Что даёт Трекаем.ру</p>
      <h2 class="big">Маршруты, люди и реальный опыт <span class="accent">в одном месте.</span></h2>
      <div class="cards">
        <article class="card rv">
          <img src="/landing/photo-ridge.jpg" alt="Двое идут по гребню" loading="lazy" />
          <div class="card-body">
            <span class="badge">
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
            <div>
              <h3>Карта на первом месте</h3>
              <p>
                Главный экран — карта на весь размер. Все походы видны на ней сразу, в 2D и в 3D.
                Двигаешь карту, и треки подгружаются.
              </p>
            </div>
          </div>
        </article>
        <article class="card rv">
          <img src="/landing/photo-summit.jpg" alt="Человек на вершине над облаками" loading="lazy" />
          <div class="card-body">
            <span class="badge">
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
                <circle cx="6" cy="18" r="2.5" />
                <circle cx="18" cy="6" r="2.5" />
                <path d="M8.5 18H15a3.5 3.5 0 0 0 0-7H9a3.5 3.5 0 0 1 0-7h6.5" />
              </svg>
            </span>
            <div>
              <h3>Поход как история</h3>
              <p>
                Трек, фото и текст живут вместе: профиль высот с отметками кадров, рассказ автора,
                комментарии к конкретным точкам.
              </p>
            </div>
          </div>
        </article>
        <article id="community" class="card rv">
          <img src="/landing/photo-camp.jpg" alt="Друзья у костра в горах" loading="lazy" />
          <div class="card-body">
            <span class="badge">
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
                <circle cx="9" cy="8" r="3.2" />
                <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
                <circle cx="17.5" cy="9" r="2.4" />
                <path d="M17 14.2c2.4.3 4 2.2 4 4.8" />
              </svg>
            </span>
            <div>
              <h3>Свои люди</h3>
              <p>
                Подписки на авторов, закрытые группы и отряды, общий поход, где у каждого свои кадры
                на одной линии.
              </p>
            </div>
          </div>
        </article>
        <article class="card rv">
          <img src="/landing/photo-lake.jpg" alt="Озеро на перевале" loading="lazy" />
          <div class="card-body">
            <span class="badge">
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
                <path d="M12 16V4M7 9l5-5 5 5" />
                <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
              </svg>
            </span>
            <div>
              <h3>Маршрут в навигатор</h3>
              <p>
                Понравившийся трек сохраняется и уходит в GPX для навигатора. Редактор уберёт шумы и
                поправит точки.
              </p>
            </div>
          </div>
        </article>
      </div>
    </div>
  </section>
</template>

<style scoped>
.why {
  padding: 50px 0 90px;
  background: var(--paper);
}

.big {
  font-size: clamp(30px, 4.2vw, 56px);
  max-width: 19em;
}

.cards {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 20px;
  margin-top: 44px;
}

.card {
  position: relative;
  border-radius: var(--r);
  overflow: hidden;
  background: var(--night);
  color: #fff;
  min-height: 320px;
  isolation: isolate;
  display: flex;
  align-items: flex-end;
}

.card img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  z-index: -2;
  transition: transform 0.8s;
}

.card:hover img {
  transform: scale(1.05);
}

.card::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  background: linear-gradient(
    0deg,
    rgba(20, 36, 58, 0.95) 0%,
    rgba(20, 36, 58, 0.55) 42%,
    rgba(20, 36, 58, 0) 78%
  );
}

.card-body {
  display: flex;
  gap: 16px;
  padding: 26px;
  align-items: flex-start;
}

.badge {
  flex: none;
  width: 44px;
  height: 44px;
  border-radius: 12px;
  background: var(--lime);
  color: var(--night);
  display: grid;
  place-items: center;
}

.badge .ic {
  width: 24px;
  height: 24px;
}

.card h3 {
  font-size: 24px;
  margin-bottom: 6px;
}

.card p {
  font-size: 14.5px;
  color: rgba(244, 242, 235, 0.92);
  max-width: 34em;
}

@media (max-width: 1000px) {
  .cards {
    grid-template-columns: 1fr;
  }
}
</style>
