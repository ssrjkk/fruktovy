# Фруктовая лавка — витрина с заявкой в Telegram

[Кейс «От прилавка до заявки»](https://ssrjkk.github.io/fruktovy/case.html): реальные экраны магазина и разбор каталога, корзины и оформления.

Одностраничный сайт «Фруктовой лавки» (Санкт-Петербург):
каталог из 25 позиций с поиском, рядами и сеткой, пакет с повтором заказа, конструктор
ящика, сезонный календарь, галерея с лайтбоксом, пять тем оформления, 2D и 3D-карточки,
автоматический помощник и передача черновика заявки продавцу в Telegram.

На сайте нет оплаты. Корзина показывает предварительный итог и готовит текст заявки.
Покупатель сам отправляет его продавцу в Telegram, где уточняет наличие, итог и способ оплаты.
В корзине можно проверить текст и скопировать его. Если Deep Link слишком длинный или Telegram не открылся, откройте чат вручную и вставьте полный текст.

Сборщик и серверное приложение не требуются: один `index.html` со своими стилями и скриптами, фото,
шрифты, иконки и превью лежат в репозитории. При открытии страница не обращается к чужим
доменам — ни CDN, ни шрифтов Google, ни пикселей аналитики; границы заданы политикой CSP
в `<head>`. Внешних встраиваний нет: карта и карточка организации удалены, все запросы
идут только на свой домен. Реальные адрес и телефоны точки не публикуются — только город.


## Демо полного цикла

[Открыть тестовую покупку](https://ssrjkk.github.io/fruktovy/#demo-order). Выберите доставку, создайте тестовый заказ, симулируйте отказ или успех оплаты и смените статус в панели продавца. Номер и статус остаются в этом браузере. Это демонстрация интерфейса и переходов состояния: нет сервера, платёжного провайдера, реальных списаний, персональных данных и уведомлений продавцу. Рабочая корзина и заявки в Telegram не меняются.

Браузерная проверка: запустите локальный HTTP-сервер и выполните `node scripts/test-shop-demo.cjs` в окружении с Playwright и Chromium (не входят в зависимости сайта). По умолчанию проверяется `http://127.0.0.1:8000`; адрес можно поменять через `BASE_URL`.

## Витрина на скриншотах

Актуальные экраны из Chromium: [каталог на компьютере](docs/screens/30-catalog.jpg),
[первый экран на телефоне](docs/screens/31-mobile.jpg) и [корзина на телефоне](docs/screens/32-checkout.jpg).
Это предпросмотр изменений, а не подтверждение выкладки на Pages.

<details>
<summary>Архив прежней версии для сравнения</summary>


| Первый экран | Ряды прилавка | Грифельная доска |
|---|---|---|
| ![первый экран](docs/screens/01-hero.jpg) | ![ряды](docs/screens/02-aisle.jpg) | ![доска](docs/screens/03-chalkboard.jpg) |

| Конструктор ящика | Галерея | Вопросы |
|---|---|---|
| ![ящик](docs/screens/04-builder.jpg) | ![галерея](docs/screens/05-gallery.jpg) | ![вопросы](docs/screens/06-faq.jpg) |

| Пакет | Заявка | Чат | Быстрый просмотр |
|---|---|---|---|
| ![пакет](docs/screens/07-basket.jpg) | ![заявка](docs/screens/08-order.jpg) | ![чат](docs/screens/09-chat.jpg) | ![просмотр](docs/screens/10-peek.jpg) |

Дальше: [блок условий доставки (архив)](docs/screens/11-visit.jpg), [просмотр фото на весь экран](docs/screens/12-lightbox.jpg),
[сезонная таблица](docs/screens/13-seasons.jpg).

Мобильная версия (390x844): [первый экран](docs/screens/20-mobile-hero.jpg),
[ряды](docs/screens/21-mobile-aisle.jpg), [пакет](docs/screens/22-mobile-basket.jpg),
[просмотр товара](docs/screens/23-mobile-peek.jpg).

Палитры целиком: [market](docs/screens/14-palette-market.jpg),
[light](docs/screens/14-palette-light.jpg), [fig](docs/screens/14-palette-fig.jpg),
[emerald](docs/screens/14-palette-emerald.jpg), [night](docs/screens/14-palette-night.jpg).

</details>

## Структура

```
index.html              витрина: разметка, стили, скрипты, данные 25 позиций
404.html                заглушка Pages, самодостаточная, со своим CSP
assets/img/*.jpg        25 кадров x 7 размеров, кадрирование заранее готово
assets/fonts/*.woff2    Golos Text для каталога и заказа, Lora для названия и первого экрана
assets/fonts.css        подключение шрифтов с font-display: swap
assets/logo.svg         фавикон и иконка манифеста
assets/qr.svg           QR на эту страницу, блок «Как найти»
assets/og.png           превью ссылки 1200x630
assets/icon-192.png     иконки для домашнего экрана и манифеста
assets/icon-512.png
assets/CREDITS.txt      лицензии фото и шрифтов, происхождение файлов
robots.txt              правила индексации
sitemap.xml             карта сайта
manifest.webmanifest    PWA-манифест
scripts/gate.mjs        статический гейт: цифры, ссылки, контраст, синхронизации
make_zip.py             сборка fruktovy-dvorets-release.zip из командной строки
AGENT_DEPLOY.md         как выложить это в репозиторий и на хостинг
NEXT_AGENT_PROMPT.md    системный промпт для того, кто продолжит работу
.github/workflows/      deploy.yml (Pages) и codeql.yml
```

## Открыть витрину на телефоне

1. Включите на телефоне и на компьютере одну и ту же сеть Wi-Fi.
2. Узнайте локальный адрес машины и запустите сервер на всех интерфейсах:

   ```bash
   python -m http.server 8080 --bind 0.0.0.0
   ```

3. На телефоне откройте `http://<адрес-компьютера>:8080/`.
4. Быстрее всего — навести камеру на QR в блоке «Как найти» (`assets/qr.svg`): он ведёт
   на опубликованный адрес.

## Локальный запуск

```bash
python -m http.server 8080     # открыть http://127.0.0.1:8080/
```

Для проверки используйте локальный HTTP-сервер, как в примере выше.

## Проверки перед push

```bash
node scripts/gate.mjs                     # статика: ссылки, каталог, контраст, FAQ 1:1, CSP
node -e "const fs=require('fs');const s=fs.readFileSync('index.html','utf8');
  [...s.matchAll(/<script(?![^>]*ld\\+json)[^>]*>([\\s\\S]*?)<\\/script>/g)]
  .forEach((m,i)=>fs.writeFileSync('_s'+i+'.js',m[1]));" && node --check _s0.js && node --check _s1.js
python make_zip.py                        # архив собирается, все 10 файлов целы
```

Гейт проверяет числами: у 25 позиций описания и уникальные кадры, месяцы сезона идут по
возрастанию, каждый генерируемый путь `assets/img/<id>-<w>x<h>.jpg` лежит в репозитории,
контраст посчитан из хексов токенов по пяти палитрам и 14 парам (порог 4.5:1, худшая пара —
5.32:1), вопросы видимого FAQ совпадают с JSON-LD знак в знак, в интерфейсе нет пиктограмм,
у всех `img` заданы `width`/`height` и `alt`, страница не ходит на чужие домены.

Статика не заменяет осмотр пикселей: фокус, reduced-motion, печать, контраст из живого DOM,
Zero-CLS и реальная раскладка на 320, 360, 390, 414 и 1440px сверяются живым браузером перед
каждым релизом (шаги в `AGENT_DEPLOY.md`).

## Деплой

1. Push в `main` → job `quality` (secret scan, `node --check`, `scripts/gate.mjs`) → job `deploy` → Pages.
2. Settings → Pages → Source: **GitHub Actions**.

Canonical-адрес: `https://ssrjkk.github.io/fruktovy/`. При подключении своего домена
заменить адрес нужно в `index.html` (canonical, og:url, JSON-LD `@id` и `url`), `robots.txt`
и `sitemap.xml` — гейт проверит, что все три сошлись на одном origin.

## Темы оформления

Пять палитр одного и того же сайта: «Живой рынок» (по умолчанию), «Светлая витрина»,
«Инжир и золото», «Изумруд и пергамент», «Ночной базар». Переключатель — свотчи в первом
экране и в мобильном меню; разметка и данные общие, отличаются только токены. Выбор
хранится в localStorage под ключом `fd.theme` и применяется маленьким инлайновым скриптом
до первой отрисовки, поэтому вспышки чужой темы при загрузке нет.

- Все палитры живут в `index.html` блоками `html[data-theme="…"]`; база — `:root`, она же `market`.
- Гейт требует, чтобы каждый проверяемый токен был переопределен во всех пяти палитрах:
  если в одной теме токен пропущен, сравнение контраста не состоится и сборка красная.
- Чтобы убрать тему, достаточно вычеркнуть её блок и кнопку — база останется рабочей.

Рядом с темами живёт переключатель `3D карточки` / `2D` (`fd.cardMode`): на тач-экранах
и при `prefers-reduced-motion: reduce` витрина сама становится в 2D.

## Данные и цены

Каталог — массив `PRODUCTS` в `index.html`, 25 позиций. Поля: `id`, `name`, `desc` (одна
строка про вкус и происхождение), `cat`, `unit`, `weightKg`, `price`, `oldPrice`, `photo`
(идентификатор кадра), `color`, `season` (месяцы по возрастанию), `tag`, `together`, `note`.

Добавить позицию — это три правки в одном месте: строка в `PRODUCTS`, ссылка в ряд
(`rows`) и кадр в `assets/img/` во всех размерах, которые запросит код:

```bash
# размеры, которые витрина просит для каждого id
node -e "const s=require('fs').readFileSync('index.html','utf8');
  const set=new Set([...s.matchAll(/photoSrc\([^,]+,\s*(\d+),\s*(\d+)\)/g)].map(m=>m[1]+'x'+m[2]));
  console.log([...set].sort().join(' '))"
```

Цены пересчитываются вручную под утренний завоз: витрина не хранит прайс на сервере,
`₽` берутся прямо из массива. Промокоды (`РЫНОК10`, `ПРИВЕТ`) и порог бесплатной доставки
(2 500 ₽) — константы в том же файле.

## Печать и движение

Печатная версия (`@media print`) оставляет на листе состав пакета, сумму и контакты,
срезая декор, карточки прилавка и плавающие кнопки — содержимое корзины можно распечатать из браузера.
Анимации наклона и поворота ящика идут только через `transform` и `opacity` внутри
`requestAnimationFrame`, `will-change` снимается в покое, `content-visibility: auto`
подключён для длинных секций, `scrollbar-gutter: stable` убирает сдвиг макета при открытии
диалогов.

## Сборка служебного архива

`python make_zip.py` собирает архив для сопровождения проекта. Флаг `--with-assets` добавляет фото и шрифты. Кнопки скачивания на витрине нет.


## План развития до полноценного магазина

[Чек-лист запуска: витрина, заказ и оплата](docs/launch-checklist.md).

Витрина покрывает поиск, выбор товара, расчёт корзины и подготовку заявки. Она не проверяет остатки
и не подтверждает заказы. «Заявка подготовлена» не означает «заказ принят».

1. **Данные магазина.** Подтвердить ассортимент, цены и единицы продажи, фотографии реальных товаров,
   зоны и сроки доставки, условия самовывоза и контакт для вопросов после покупки.
2. **Маршрут покупателя.** Проверить на телефоне и с клавиатуры: поиск → карточка → корзина →
   условия получения → черновик заявки → резервный путь копирования без Telegram.
   Перед выкладкой сверить код на Pages и пройти этот маршрут на опубликованной версии.
3. **Отдельно, если магазин принимает заказы на сайте.** Добавить серверный учёт наличия,
   создание заказа и его статус, затем оплату через провайдера. Не собирать реквизиты на витрине
   и не показывать подтверждение до ответа сервера.

## Лицензии ассетов

Фотографии взяты у Pexels и Wikimedia Commons. Лицензии зависят от кадра; шрифты — SIL Open Font License 1.1.
Список идентификаторов кадров, размеров и происхождения файлов лежит в `assets/CREDITS.txt`.
Все ассеты скопированы в репозиторий, страница ничего не подгружает извне.

## English (brief)

Static Saint Petersburg storefront with 25 catalog items, search, a basket, a crate builder and
a Telegram order draft. The buyer sends the draft; the seller confirms availability, price and
payment separately. The site does not take payments or track order statuses.

Everything ships as static files — `index.html` with its own CSS and JS, photos, fonts,
icons and social preview committed to the repository. A `Content-Security-Policy` meta and
`scripts/gate.mjs` keep that promise: the gate counts contrast ratios from the palette hex
values across all five themes (4.5:1 floor), verifies that every generated image path exists
in the repo, checks that the visible FAQ matches the JSON-LD question for question, and
rejects third-party hosts, placeholder domains, emoji in the interface and images without
`width`/`height`.

Run it locally with `python -m http.server 8080`, check with `node scripts/gate.mjs`,
publish by pushing to `main` — GitHub Actions runs the gate and deploys to GitHub Pages at
`https://ssrjkk.github.io/fruktovy/`.

## Документация

- [Deploy](AGENT_DEPLOY.md)

## Author

**Made by [ssrjkk](https://github.com/ssrjkk).**
