# 🎬 VIRAL VIDEO FACTORY — АВТОГЕНЕРАЦИЯ ТЕМ

## ✅ ЧТО ДОБАВЛЕНО

### **1. API Route для генерации тем**
- **Файл:** `app/api/generate-topics/route.ts`
- **Функция:** Генерирует 10 вирусных тем через Claude API
- **Возвращает:** JSON с темами, viral potential, structure type

### **2. Компонент выбора темы**
- **Файл:** `components/TopicSelector.tsx`
- **3 режима:**
  - AI генерация (10 тем на выбор)
  - Ручной ввод
  - Быстрые примеры

### **3. Обновлённый New Project**
- **Файл:** `app/new-project/page.tsx`
- **Workflow:**
  1. Выбор темы (AI или ручной)
  2. Настройки (duration, atmosphere)
  3. Генерация сценария с прогрессом

---

## 📦 УСТАНОВКА

### **Шаг 1: Скопировать файлы в Replit**

**1. API Route:**
```bash
# Создай: app/api/generate-topics/route.ts
# Скопируй содержимое из api-generate-topics.ts
```

**2. Компонент:**
```bash
# Создай: components/TopicSelector.tsx
# Скопируй содержимое из TopicSelector.tsx
```

**3. Обновлённая страница:**
```bash
# Замени: app/new-project/page.tsx
# На содержимое из NewProject-updated.tsx
```

---

### **Шаг 2: Установить зависимости**

```bash
npm install lucide-react
```

Иконки уже импортированы в компонентах:
- `Sparkles` — для AI функций
- `Edit3` — для ручного ввода
- `RefreshCw` — для обновления тем
- `ArrowRight`, `ArrowLeft` — навигация

---

### **Шаг 3: Добавить CSS для слайдера**

**В файл:** `app/globals.css`

```css
/* Range slider styling */
.slider::-webkit-slider-thumb {
  appearance: none;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: #9333ea; /* purple-600 */
  cursor: pointer;
  border: 3px solid #1f2937; /* gray-800 */
  box-shadow: 0 0 0 4px rgba(147, 51, 234, 0.2);
}

.slider::-moz-range-thumb {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: #9333ea;
  cursor: pointer;
  border: 3px solid #1f2937;
  box-shadow: 0 0 0 4px rgba(147, 51, 234, 0.2);
}

.slider::-webkit-slider-runnable-track {
  height: 8px;
  background: linear-gradient(
    to right,
    #9333ea 0%,
    #9333ea var(--slider-value, 50%),
    #374151 var(--slider-value, 50%),
    #374151 100%
  );
  border-radius: 4px;
}

.slider::-moz-range-track {
  height: 8px;
  background: #374151;
  border-radius: 4px;
}

.slider::-moz-range-progress {
  height: 8px;
  background: #9333ea;
  border-radius: 4px;
}
```

---

### **Шаг 4: Проверить API ключ**

Убедись что в Replit Secrets есть:
```
ANTHROPIC_API_KEY=sk-ant-...
```

Или Replit уже подключил Anthropic через интеграцию.

---

## 🚀 КАК РАБОТАЕТ

### **User Flow:**

```
1. Открывает "New Project"
   ↓
2. Видит 2 опции:
   [✨ AI выберет темы]
   [✍️ Я сам введу]
   ↓
3a. Выбрал AI:
   → Генерируется 10 тем
   → Выбирает одну
   → Видит viral potential ⭐⭐⭐⭐⭐
   ↓
3b. Выбрал ручной ввод:
   → Вводит тему в textarea
   → Или выбирает из примеров
   ↓
4. Настройки:
   → Duration slider (60-90s)
   → Atmosphere dropdown
   ↓
5. Генерация сценария:
   → Прогресс бар
   → Статусы (Анализ → Структура → Сцены → Промпты)
   ↓
6. Переход к Project Detail
```

---

## 🎨 UI КОМПОНЕНТЫ

### **1. TopicSelector**

**3 режима:**

**Режим "choose":**
- 2 большие карточки
- Градиентный фон для AI опции
- Иконки Sparkles и Edit3

**Режим "generate":**
- Сетка из 10 карточек с темами
- Каждая карточка:
  - Заголовок
  - Описание
  - Badge (ШОКОВЫЙ ФАКТ / ИСТОРИЯ ГЕРОЯ)
  - Viral potential звёздочки
  - Estimated views
- Кнопки: [🔄 Другие темы] [Далее →]

**Режим "manual":**
- Textarea для ввода
- 6 быстрых примеров-кнопок
- Кнопка [Далее →]

---

### **2. Settings Page**

**Layout:**
```
┌─────────────────────┬─────────────────────┐
│ Settings Panel      │ AI Pipeline Preview │
│                     │                     │
│ Duration Slider     │ 1️⃣ Сценарий         │
│ Atmosphere Select   │ 2️⃣ Промпты изобр.  │
│                     │ 3️⃣ Промпты анимац. │
│                     │ 4️⃣ Озвучка         │
└─────────────────────┴─────────────────────┘
          [Сгенерировать сценарий]
```

---

### **3. Generating Screen**

**Прогресс:**
- Круглая иконка с пульсацией
- Прогресс бар 0-100%
- 5 статусов с чекбоксами
- Анимация появления статусов

---

## 🧪 ТЕСТИРОВАНИЕ

### **1. Тест генерации тем:**

```bash
# Открой в браузере:
https://your-app.replit.dev/api/generate-topics

# Или через curl:
curl -X POST https://your-app.replit.dev/api/generate-topics \
  -H "Content-Type: application/json" \
  -d '{"category": "mixed", "count": 10}'
```

**Ожидаемый результат:**
```json
{
  "success": true,
  "topics": [
    {
      "title": "Отряд 731",
      "description": "...",
      "viral_potential": 5,
      "structure_type": "shock",
      "atmosphere": "dark"
    }
  ]
}
```

---

### **2. Тест UI:**

1. Открой `/new-project`
2. Нажми "AI выберет темы"
3. Дождись генерации (5-10 сек)
4. Выбери тему
5. Проверь что данные передались на страницу Settings

---

## 🐛 TROUBLESHOOTING

### **Проблема 1: "Claude API error"**

**Причина:** Нет ANTHROPIC_API_KEY

**Решение:**
```bash
# В Replit Secrets добавь:
ANTHROPIC_API_KEY=sk-ant-...
```

---

### **Проблема 2: "No JSON found in response"**

**Причина:** Claude вернул текст вместо JSON

**Решение:** Уже есть fallback темы в коде. Но можно улучшить промпт:
```typescript
// В api-generate-topics.ts измени temperature:
temperature: 0.7  // Вместо 0.9 для более стабильного JSON
```

---

### **Проблема 3: Темы на английском**

**Причина:** Claude иногда возвращает на английском

**Решение:** В промпте добавлено:
```
Все темы должны быть на РУССКОМ языке.
```

---

### **Проблема 4: Иконки не показываются**

**Причина:** Не установлен lucide-react

**Решение:**
```bash
npm install lucide-react
```

---

## 📊 МЕТРИКИ

### **Что логируется:**

```typescript
console.log('🧠 Generating topics via Claude...');
console.log('📝 Claude response:', content.substring(0, 200));
console.log(`✅ Generated ${data.topics.length} topics`);
```

### **Отслеживание:**

В Replit Console можно видеть:
- Время генерации тем
- Сколько тем вернулось
- Ошибки API

---

## 🎯 СЛЕДУЮЩИЕ ШАГИ

После установки этого функционала:

1. **Протестировать весь flow**
2. **Добавить больше примеров** (Кнопки быстрых тем)
3. **Улучшить промпт** для более разнообразных тем
4. **Добавить категории** (История, Наука, Конспирология)
5. **Сохранять избранные темы** в localStorage

---

## ✅ ЧЕКЛИСТ УСТАНОВКИ

- [ ] Скопировал `api-generate-topics.ts` в `app/api/generate-topics/route.ts`
- [ ] Скопировал `TopicSelector.tsx` в `components/TopicSelector.tsx`
- [ ] Обновил `app/new-project/page.tsx`
- [ ] Установил `npm install lucide-react`
- [ ] Добавил CSS для слайдера в `globals.css`
- [ ] Проверил ANTHROPIC_API_KEY в Secrets
- [ ] Протестировал `/api/generate-topics`
- [ ] Протестировал UI в браузере
- [ ] Сгенерировал тестовый проект

---

**🎉 ГОТОВО! Теперь у вас автоматическая генерация вирусных тем!**
