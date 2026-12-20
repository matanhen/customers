import { base44 } from '@/api/base44Client';
import { ALL_EXPENSE_ITEMS } from '@/components/financial/expenseCategories';

const buildPrompt = (mappingNote = '') => `אתה מומחה לניתוח פיננסי. קיבלת רשימת שמות בתי עסק/מקורות מתנועות חשבון בנק וכרטיס אשראי בישראל.

## משימתך: סווג כל שם לרשומה אחת מרשימת הסעיפים (השתמש בשם המדויק מהרשימה):
${ALL_EXPENSE_ITEMS.join(', ')}

## התאמות נפוצות:
- יוחננוף/שופרסל/רמי לוי/יש חסד/קרפור/מרקט/אלונית/פירות → מזון ומכולת
- סופר פארם/גוד פארם/מכבי פארם/ניו פארם → סופר פארם
- WOLT/פיצה/מקדונלדס/ארומה/בורגרים/שווארמה/קפה/מסעדה/מזנון/סנדביץ → בילויים ומסעדות
- זארה/ZARA/פוקס/אדידס/דלתא/שילב/ביגוד/אופנה/נעליים/סטרדיווריוס/סלקשיין/TCP/שיין → בגדים ונעליים
- SHEIN/ALIEXPRESS/NEXT/ZARA ONLINE → בגדים ונעליים
- NETFLIX/APPLE.COM → טלויזיה ואינטרנט
- דלק/פז/סונול/חניה/חניון → דלק וחניה
- ביטוח ישיר-חיים → ביטוחי חיים
- שרותי בריאות כללית → קופת חולים
- יהב/דמי כרטיס/תנועת מס/עמלה → עמלות וריביות בנקים
- משיכה מבנקט → מזומן
- מלון/קראון פלזה/חופשה → חופשה / טיול
- ביטוח לאומי → ביטוח לאומי
- קרביץ/משחקיות/צעצוע → חוגים וקייטנות
- קניות לבית/ריהוט/סופר אלונית → מזון ומכולת
- אם שם הוא העברה בנקאית או שם של אדם → הוראות קבע
- אם אינך בטוח → אחר${mappingNote}

החזר JSON תקין בלבד עם סיווג לכל שם ברשימה.`;

export function normalizeExpenseItem(raw) {
  const value = String(raw || '').trim();
  if (ALL_EXPENSE_ITEMS.includes(value)) return value;
  const found = ALL_EXPENSE_ITEMS.find(i => value && (i.includes(value) || value.includes(i)));
  return found || 'אחר';
}

// Classifies transaction names (merchants) into the app's expense items.
// Returns { [name]: item }. Throws on failure.
export async function classifyExpenseNames(names, expenseMappings = []) {
  const expenseNames = [...new Set((names || []).filter(Boolean))];
  if (!expenseNames.length) return {};

  let mappingNote = '';
  if (expenseMappings.length) {
    const lines = expenseMappings.map(m => `- "${m.keyword}" → ${m.target_item}`).join('\n');
    mappingNote = `\n\n## מיפויים מותאמים אישית (עדיפות גבוהה):\n${lines}`;
  }

  const res = await base44.integrations.Core.InvokeLLM({
    prompt: buildPrompt(mappingNote) + `\n\nרשימת השמות לסיווג:\n${expenseNames.join('\n')}`,
    response_json_schema: {
      type: 'object',
      properties: {
        classifications: {
          type: 'array',
          items: {
            type: 'object',
            properties: { name: { type: 'string' }, item: { type: 'string' } },
            required: ['name', 'item'],
          },
        },
      },
      required: ['classifications'],
    },
  });

  const classification = {};
  (res?.classifications || []).forEach(c => {
    if (c?.name) classification[c.name] = normalizeExpenseItem(c.item);
  });
  return classification;
}