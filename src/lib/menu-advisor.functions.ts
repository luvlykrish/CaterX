import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { DIETS, EVENT_TYPES, FORMATS, type Diet, type EventType, type Format } from "./pricing";

const COURSES = ["Starter", "Main", "Sides", "Dessert", "Beverage"] as const;
type Course = (typeof COURSES)[number];

const menuOptionSchema = z.object({
  headline: z.string().min(1).max(120),
  summary: z.string().min(1).max(400),
  mealFormat: z.enum(FORMATS),
  menu: z.array(z.object({
    course: z.enum(COURSES),
    name: z.string().min(1).max(100),
    description: z.string().min(1).max(200),
  }).strict()).min(4).max(10),
  dietaryNotes: z.array(z.string().min(1).max(300)).max(4),
  practicalNotes: z.array(z.string().min(1).max(300)).max(4),
  budgetGuidance: z.string().min(1).max(320),
}).strict();

const menuPlanSchema = z.object({
  options: z.array(menuOptionSchema).min(2).max(3),
}).strict();

const menuAdvisorInputSchema = z.object({
  token: z.string().nullable().optional(),
  eventType: z.enum(EVENT_TYPES),
  guests: z.number().int().min(20).max(5000),
  diet: z.enum(DIETS),
  mealFormat: z.enum(FORMATS),
  budgetPerPerson: z.number().min(100).max(10000).nullable(),
  dietaryNeeds: z.string().trim().max(250),
  description: z.string().trim().min(20).max(800),
});

export type MenuRecommendation = z.infer<typeof menuOptionSchema>;
export type MenuAdvisorSelection = { eventType: EventType; guests: number; diet: Diet; format: Format };
export type MenuPlanResult =
  | { success: true; source: "ai" | "standard"; options: MenuRecommendation[] }
  | { success: false; error: string };

type Dish = { name: string; description: string };
type DishLibrary = Record<Course, Dish[]>;

const SHARED_SIDES: Dish[] = [
  { name: "Jeera Rice", description: "Fragrant basmati rice tempered with cumin." },
  { name: "Veg Pulao", description: "Saffron-scented rice with peas and whole spices." },
  { name: "Garlic Naan", description: "Soft tandoor-baked bread brushed with garlic butter." },
  { name: "Tandoori Roti", description: "Whole-wheat flatbread from the tandoor." },
  { name: "Mixed Raita", description: "Chilled yoghurt with cucumber and roasted cumin." },
];
const SHARED_DESSERTS: Dish[] = [
  { name: "Gulab Jamun", description: "Warm milk-solid dumplings in cardamom syrup." },
  { name: "Rasmalai", description: "Soft paneer discs in lightly sweetened saffron milk." },
  { name: "Moong Dal Halwa", description: "Slow-cooked lentil halwa with ghee and nuts." },
  { name: "Kheer", description: "Creamy rice pudding with cardamom and pistachio." },
];
const SHARED_BEVERAGES: Dish[] = [
  { name: "Masala Chaach", description: "Light, chilled buttermilk with roasted cumin." },
  { name: "Jaljeera", description: "Tangy cumin and mint cooler." },
  { name: "Lemon Mint Cooler", description: "Fresh lime with crushed mint and a hint of sugar." },
];

const VEG_LIBRARY: DishLibrary = {
  Starter: [
    { name: "Mini Paneer Tikka", description: "Smoky paneer bites with a fresh mint chutney." },
    { name: "Hara Bhara Kebab", description: "Spinach and pea patties with roasted spices." },
    { name: "Crispy Corn", description: "Golden corn kernels tossed with chilli and herbs." },
    { name: "Veg Spring Rolls", description: "Crisp rolls with seasoned vegetables and a sweet chilli dip." },
  ],
  Main: [
    { name: "Dal Makhani", description: "Slow-cooked black lentils finished with a creamy tempering." },
    { name: "Paneer Butter Masala", description: "Soft paneer in a tomato-cashew gravy." },
    { name: "Kadai Paneer", description: "Paneer with capsicum in a coarsely ground masala." },
    { name: "Malai Kofta", description: "Potato and paneer dumplings in a mild cream gravy." },
    { name: "Chole Masala", description: "Chickpeas simmered in a tangy, spiced onion gravy." },
  ],
  Sides: SHARED_SIDES,
  Dessert: SHARED_DESSERTS,
  Beverage: SHARED_BEVERAGES,
};

const MIXED_LIBRARY: DishLibrary = {
  Starter: [
    { name: "Chicken Seekh Kebab", description: "Minced chicken kebabs with herbs and roasted spices." },
    { name: "Chicken Malai Tikka", description: "Creamy, mildly spiced chicken from the tandoor." },
    { name: "Fish Amritsari", description: "Crisp-fried fish with carom seeds and lemon." },
    { name: "Mini Paneer Tikka", description: "Smoky paneer bites with a fresh mint chutney." },
  ],
  Main: [
    { name: "Murgh Masala", description: "Chicken in a balanced onion-tomato gravy." },
    { name: "Butter Chicken", description: "Tender chicken in a rich tomato and butter sauce." },
    { name: "Mutton Rogan Josh", description: "Slow-cooked mutton in a Kashmiri-style gravy." },
    { name: "Dal Tadka", description: "Yellow lentils finished with garlic and cumin." },
    { name: "Paneer Butter Masala", description: "Soft paneer in a tomato-cashew gravy." },
  ],
  Sides: SHARED_SIDES,
  Dessert: SHARED_DESSERTS,
  Beverage: SHARED_BEVERAGES,
};

const OPTION_STYLES = ["Classic home-style", "Festive favourites", "Light and fresh"] as const;

function standardOption(data: z.infer<typeof menuAdvisorInputSchema>, index: number): MenuRecommendation {
  const pureVeg = data.diet === "Pure Veg";
  const library = pureVeg ? VEG_LIBRARY : MIXED_LIBRARY;
  const isBuffet = data.mealFormat === "Full Buffet";
  const pick = (dishes: Dish[], count: number) =>
    Array.from({ length: count }, (_, k) => dishes[(index + k) % dishes.length]).filter((dish): dish is Dish => dish !== undefined);
  const withCourse = (course: Course, dishes: Dish[]) => dishes.map((dish) => ({ course, ...dish }));
  const style = OPTION_STYLES[index % OPTION_STYLES.length];

  return {
    headline: `${style} ${data.mealFormat.toLowerCase()} for ${data.eventType}`,
    summary: `${style} ${isBuffet ? "buffet" : "thali"} menu for ${data.guests} guests. ${pureVeg ? "Fully vegetarian." : "Mixes vegetarian and non-vegetarian dishes."}`,
    mealFormat: data.mealFormat,
    menu: [
      ...withCourse("Starter", pick(library.Starter, isBuffet ? 2 : 1)),
      ...withCourse("Main", pick(library.Main, isBuffet ? 2 : 1)),
      ...withCourse("Sides", pick(SHARED_SIDES, 2)),
      ...withCourse("Dessert", pick(SHARED_DESSERTS, 1)),
      ...withCourse("Beverage", pick(SHARED_BEVERAGES, 1)),
    ],
    dietaryNotes: pureVeg
      ? ["The menu is fully vegetarian", data.dietaryNeeds ? `Please confirm: ${data.dietaryNeeds}` : "Confirm allergen and Jain requirements directly with the caterer"]
      : ["The menu mixes vegetarian and non-vegetarian dishes", data.dietaryNeeds ? `Please confirm: ${data.dietaryNeeds}` : "Separate vegetarian and non-vegetarian serving equipment with the caterer"],
    practicalNotes: [
      "The AI planner is unavailable right now, so this is a standard menu. Edit, remove or add dishes to match your event.",
      "Confirm final dish availability with the assigned caterer",
      "Ask the caterer to label allergens and dietary sections clearly",
    ],
    budgetGuidance: data.budgetPerPerson
      ? `Use this concept as a starting point around ₹${data.budgetPerPerson} per plate; final availability and price should come from a verified caterer.`
      : "No target budget was supplied. Confirm a final per-plate range with a verified caterer before booking.",
  };
}

function standardOptions(data: z.infer<typeof menuAdvisorInputSchema>): MenuRecommendation[] {
  return [0, 1, 2].map((index) => standardOption(data, index));
}

export const recommendMenu = createServerFn({ method: "POST" })
  .validator((input) => menuAdvisorInputSchema.parse(input))
  .handler(async ({ data }): Promise<MenuPlanResult> => {
    const user = await (await import("./auth.server")).verifySessionToken(data.token);
    if (!user) throw new Error("Unauthorized");
    const standard = (): MenuPlanResult => ({ success: true, source: "standard", options: standardOptions(data) });
    const apiKey = process.env["OPENAI_API_KEY"]?.trim();
    if (!apiKey) {
      return standard();
    }

    try {
      const model = process.env["OPENAI_MODEL"]?.trim() || "gpt-4o-mini";
      const response = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          temperature: 0.7,
          response_format: { type: "json_object" },
          messages: [
            {
              role: "system",
              content: `You are CaterX's event menu planner. Return valid JSON only, shaped as {"options": [...]} with exactly 3 distinct menu options. Each option has: headline, summary, mealFormat, menu (4-10 items, each with course one of Starter, Main, Sides, Dessert, Beverage, plus name and description), dietaryNotes, practicalNotes, and budgetGuidance. Every option must use the requested mealFormat (Thali Box or Full Buffet). Thali Box: one or two dishes per main course, served as a set plate. Full Buffet: several starters and mains with live-station variety. Respect the diet style strictly: Pure Veg must contain no meat, fish, or egg. Build the menu around the event brief the customer wrote, and use the guest count and budget. Keep the three options clearly different in cuisine style and dishes. Never claim dishes are allergy-safe or caterer-confirmed.`,
            },
            {
              role: "user",
              content: JSON.stringify({
                eventType: data.eventType,
                guests: data.guests,
                dietaryStyle: data.diet,
                requestedMealFormat: data.mealFormat,
                targetBudgetPerPlate: data.budgetPerPerson,
                dietaryNeeds: data.dietaryNeeds,
                eventBrief: data.description,
              }),
            },
          ],
        }),
      });

      if (!response.ok) {
        const status = response.status;
        console.error("[menu-advisor] OpenAI request failed", { status });
        if (status === 429) return { success: false, error: "The menu planner is busy. Please wait a little before requesting another suggestion." };
        if (status === 401) return { success: false, error: "Menu planning is not configured. Please contact CaterX for help." };
        return standard();
      }

      const payload = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
      const outputText = payload.choices?.[0]?.message?.content;
      if (!outputText) return standard();

      const parsed = menuPlanSchema.safeParse(JSON.parse(outputText));
      if (!parsed.success) {
        console.error("[menu-advisor] Structured response did not match its schema", { issueCount: parsed.error.issues.length });
        return standard();
      }

      const options = parsed.data.options.map((option) => ({ ...option, mealFormat: data.mealFormat }));
      return { success: true, source: "ai", options };
    } catch (error) {
      console.error("[menu-advisor] OpenAI request failed", { name: error instanceof Error ? error.name : "UnknownError" });
      return standard();
    }
  });