import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { DIETS, EVENT_TYPES, FORMATS, type Diet, type EventType, type Format } from "./pricing";

const menuRecommendationSchema = z.object({
  headline: z.string().min(1).max(120),
  summary: z.string().min(1).max(400),
  mealFormat: z.enum(FORMATS),
  menu: z.array(z.object({
    course: z.enum(["Starter", "Main", "Sides", "Dessert", "Beverage"]),
    name: z.string().min(1).max(100),
    description: z.string().min(1).max(200),
  }).strict()).min(4).max(8),
  dietaryNotes: z.array(z.string().min(1).max(300)).max(4),
  practicalNotes: z.array(z.string().min(1).max(300)).max(4),
  budgetGuidance: z.string().min(1).max(320),
}).strict();

const menuAdvisorInputSchema = z.object({
  eventType: z.enum(EVENT_TYPES),
  guests: z.number().int().min(20).max(5000),
  diet: z.enum(DIETS),
  budgetPerPerson: z.number().min(100).max(10000).nullable(),
  dietaryNeeds: z.string().trim().max(250),
  description: z.string().trim().min(20).max(800),
});

export type MenuRecommendation = z.infer<typeof menuRecommendationSchema>;
export type MenuAdvisorSelection = { eventType: EventType; guests: number; diet: Diet; format: Format };
export type MenuRecommendationResult =
  | { success: true; recommendation: MenuRecommendation }
  | { success: false; error: string };

function fallbackRecommendation(data: z.infer<typeof menuAdvisorInputSchema>): MenuRecommendation {
  const pureVeg = data.diet === "Pure Veg";
  const fullBuffet = data.eventType === "Wedding Buffet";
  const mealFormat: Format = fullBuffet ? "Full Buffet" : "Thali Box";
  const menu = pureVeg
    ? [
        { course: "Starter" as const, name: "Mini Paneer Tikka", description: "Smoky paneer bites with a fresh mint chutney." },
        { course: "Main" as const, name: "Dal Makhani", description: "Slow-cooked black lentils finished with a creamy tempering." },
        { course: "Sides" as const, name: "Paneer Butter Masala", description: "Soft paneer in a tomato-cashew gravy." },
        { course: "Sides" as const, name: "Jeera Rice", description: "Fragrant basmati rice tempered with cumin." },
        { course: "Beverage" as const, name: "Masala Chaach", description: "Light, chilled buttermilk with roasted cumin." },
        { course: "Dessert" as const, name: "Gulab Jamun", description: "Warm milk-solid dumplings in cardamom syrup." },
      ]
    : [
        { course: "Starter" as const, name: "Chicken Seekh Kebab", description: "Minced chicken kebabs with herbs and roasted spices." },
        { course: "Main" as const, name: "Murgh Masala", description: "Chicken in a balanced onion-tomato gravy." },
        { course: "Sides" as const, name: "Dal Tadka", description: "Yellow lentils finished with garlic and cumin." },
        { course: "Sides" as const, name: "Jeera Rice", description: "Fragrant basmati rice tempered with cumin." },
        { course: "Beverage" as const, name: "Masala Chaach", description: "Light, chilled buttermilk with roasted cumin." },
        { course: "Dessert" as const, name: "Gulab Jamun", description: "Warm milk-solid dumplings in cardamom syrup." },
      ];

  return {
    headline: `${data.eventType} ${pureVeg ? "vegetarian" : "mixed-diet"} menu`,
    summary: `A practical ${mealFormat.toLowerCase()} menu for ${data.guests} guests, balanced around familiar Indian flavours and efficient catering service.`,
    mealFormat,
    menu,
    dietaryNotes: pureVeg
      ? ["The menu is fully vegetarian", data.dietaryNeeds ? `Please confirm: ${data.dietaryNeeds}` : "Confirm allergen and Jain requirements directly with the kitchen"]
      : ["The menu mixes vegetarian and non-vegetarian dishes", data.dietaryNeeds ? `Please confirm: ${data.dietaryNeeds}` : "Separate vegetarian and non-vegetarian serving equipment with the kitchen"],
    practicalNotes: ["Confirm final dish availability with the assigned kitchen", "Add live counters or extra accompaniments only after capacity confirmation", "Ask the kitchen to label allergens and dietary sections clearly"],
    budgetGuidance: data.budgetPerPerson
      ? `Use this concept as a starting point around ₹${data.budgetPerPerson} per plate; final availability and price should come from a verified kitchen.`
      : "No target budget was supplied. Confirm a final per-plate range with a verified kitchen before booking.",
  };
}

export const recommendMenu = createServerFn({ method: "POST" })
  .validator((input) => menuAdvisorInputSchema.parse(input))
  .handler(async ({ data }): Promise<MenuRecommendationResult> => {
    const apiKey = process.env["OPENAI_API_KEY"]?.trim();
    if (!apiKey) {
      return { success: true, recommendation: fallbackRecommendation(data) };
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
              content: "You are CaterX's event menu planner. Return valid JSON only matching this shape: headline, summary, mealFormat (Thali Box or Full Buffet), menu (4-8 items with course, name, description), dietaryNotes, practicalNotes, and budgetGuidance. Use practical culturally appropriate catering menus. Never claim dishes are allergy-safe or kitchen-confirmed.",
            },
            {
              role: "user",
              content: JSON.stringify({
                eventType: data.eventType,
                guests: data.guests,
                dietaryStyle: data.diet,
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
        return { success: true, recommendation: fallbackRecommendation(data) };
      }

      const payload = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
      const outputText = payload.choices?.[0]?.message?.content;
      if (!outputText) return { success: true, recommendation: fallbackRecommendation(data) };

      const parsed = menuRecommendationSchema.safeParse(JSON.parse(outputText));
      if (!parsed.success) {
        console.error("[menu-advisor] Structured response did not match its schema", { issueCount: parsed.error.issues.length });
        return { success: true, recommendation: fallbackRecommendation(data) };
      }

      return { success: true, recommendation: parsed.data };
    } catch (error) {
      console.error("[menu-advisor] OpenAI request failed", { name: error instanceof Error ? error.name : "UnknownError" });
      return { success: true, recommendation: fallbackRecommendation(data) };
    }
  });