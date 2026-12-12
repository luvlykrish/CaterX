import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Check, ChefHat, LoaderCircle, Plus, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DIETS, EVENT_TYPES, FORMATS, type Diet, type EventType, type Format, type Quote } from "@/lib/pricing";
import { recommendMenu, type MenuRecommendation } from "@/lib/menu-advisor.functions";
import type { LeadMenu } from "@/lib/mongo-data.functions";

const COURSE_OPTIONS = ["Starter", "Main", "Sides", "Dessert", "Beverage"] as const;
const MAX_MENU_ITEMS = 12;

type MenuItemDraft = { course: string; name: string; description: string };
type PlanState = { source: "ai" | "standard"; options: MenuRecommendation[] };

type MenuAdvisorProps = {
  onApplyRecommendation: (selection: Quote, menu: LeadMenu) => void;
  signedIn: boolean;
  sessionReady: boolean;
  sessionError: boolean;
};

function isEventType(value: string): value is EventType {
  return EVENT_TYPES.some((eventType) => eventType === value);
}

function isDiet(value: string): value is Diet {
  return DIETS.some((diet) => diet === value);
}

function isFormat(value: string): value is Format {
  return FORMATS.some((format) => format === value);
}

function toDraftItems(option: MenuRecommendation): MenuItemDraft[] {
  return option.menu.map((item) => ({ course: item.course, name: item.name, description: item.description }));
}

export function MenuAdvisor({ onApplyRecommendation, signedIn, sessionReady, sessionError }: MenuAdvisorProps) {
  const requestRecommendation = useServerFn(recommendMenu);
  const [eventType, setEventType] = useState<EventType>("Corporate Lunch");
  const [guestCount, setGuestCount] = useState("100");
  const [diet, setDiet] = useState<Diet>("Pure Veg");
  const [mealFormat, setMealFormat] = useState<Format>("Thali Box");
  const [budgetPerPerson, setBudgetPerPerson] = useState("");
  const [dietaryNeeds, setDietaryNeeds] = useState("");
  const [description, setDescription] = useState("");
  const [plan, setPlan] = useState<PlanState | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [draftItems, setDraftItems] = useState<MenuItemDraft[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);

  const guests = Number(guestCount);
  const budget = budgetPerPerson.trim() === "" ? null : Number(budgetPerPerson);
  const canSubmit = signedIn && sessionReady && !sessionError && description.trim().length >= 20
    && Number.isInteger(guests)
    && guests >= 20
    && guests <= 5000
    && (budget === null || (Number.isFinite(budget) && budget >= 100 && budget <= 10000));

  function selectOption(index: number) {
    const option = plan?.options[index];
    if (!option) return;
    setSelectedIndex(index);
    setDraftItems(toDraftItems(option));
  }

  function applyMenu() {
    const option = plan?.options[selectedIndex];
    if (!option) return;
    const items = draftItems
      .map((item) => ({ course: item.course, name: item.name.trim(), description: item.description.trim() }))
      .filter((item) => item.name.length > 0);
    if (items.length === 0) return;

    onApplyRecommendation({
      eventType,
      guests,
      diet,
      format: option.mealFormat,
      setup: "food",
    }, {
      headline: option.headline,
      mealFormat: option.mealFormat,
      summary: option.summary,
      items,
    });
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || isGenerating) return;
    const token = localStorage.getItem("caterx_session_token");
    if (!token) {
      setErrorMessage("Please sign in with a verified CaterX account to use the menu planner.");
      return;
    }

    setIsGenerating(true);
    setErrorMessage(null);

    try {
      const result = await requestRecommendation({
        data: {
          token,
          eventType,
          guests,
          diet,
          mealFormat,
          budgetPerPerson: budget,
          dietaryNeeds,
          description,
        },
      });

      const firstOption = result.success ? result.options[0] : undefined;
      if (result.success && firstOption) {
        setPlan({ source: result.source, options: result.options });
        setSelectedIndex(0);
        setDraftItems(toDraftItems(firstOption));
      } else if (!result.success) {
        setErrorMessage(result.error);
      }
    } catch (error) {
      console.error("Could not generate menu", error);
      setErrorMessage("The menu planner could not finish this request. Please check your sign-in and try again.");
    } finally {
      setIsGenerating(false);
    }
  }

  return (
    <section id="menu-planner" className="bg-secondary/50 py-16 sm:py-20">
      <div className="mx-auto max-w-6xl px-4">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-flex items-center gap-2 rounded-full bg-card px-3 py-1 text-xs font-semibold uppercase text-primary shadow-sm">
            <Sparkles className="h-3.5 w-3.5" /> AI menu planner
          </span>
          <h2 className="mt-4 text-3xl font-bold sm:text-4xl">A menu made for your event</h2>
          <p className="mt-3 text-muted-foreground">Share the details that matter; get a menu concept and a meal format to match.</p>
        </div>

        <div className="mt-9 grid overflow-hidden rounded-2xl border bg-card shadow-sm lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
          <form onSubmit={handleSubmit} className="space-y-5 p-5 sm:p-8">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="menu-event-type" className="mb-2 block text-sm font-medium">Event type</label>
                <Select value={eventType} onValueChange={(value) => { if (isEventType(value)) setEventType(value); }}>
                  <SelectTrigger id="menu-event-type" aria-label="Event type"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {EVENT_TYPES.map((option) => <SelectItem key={option} value={option}>{option}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label htmlFor="menu-guests" className="mb-2 block text-sm font-medium">Guests</label>
                <Input
                  id="menu-guests"
                  type="number"
                  min={20}
                  max={5000}
                  step={10}
                  required
                  value={guestCount}
                  onChange={(event) => setGuestCount(event.target.value)}
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="menu-diet" className="mb-2 block text-sm font-medium">Diet style</label>
                <Select value={diet} onValueChange={(value) => { if (isDiet(value)) setDiet(value); }}>
                  <SelectTrigger id="menu-diet" aria-label="Diet style"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {DIETS.map((option) => <SelectItem key={option} value={option}>{option}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label htmlFor="menu-budget" className="mb-2 block text-sm font-medium">Target budget per plate (₹)</label>
                <Input
                  id="menu-budget"
                  type="number"
                  min={100}
                  max={10000}
                  step={50}
                  placeholder="Optional"
                  value={budgetPerPerson}
                  onChange={(event) => setBudgetPerPerson(event.target.value)}
                />
              </div>
            </div>

            <div>
              <label htmlFor="menu-meal-format" className="mb-2 block text-sm font-medium">Meal format</label>
              <Select value={mealFormat} onValueChange={(value) => { if (isFormat(value)) setMealFormat(value); }}>
                <SelectTrigger id="menu-meal-format" aria-label="Meal format"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {FORMATS.map((option) => <SelectItem key={option} value={option}>{option}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>

            <div>
              <label htmlFor="menu-dietary-needs" className="mb-2 block text-sm font-medium">Dietary needs or cuisines</label>
              <Input
                id="menu-dietary-needs"
                maxLength={250}
                placeholder="e.g. Jain options, no nuts, South Indian dishes"
                value={dietaryNeeds}
                onChange={(event) => setDietaryNeeds(event.target.value)}
              />
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between gap-3">
                <label htmlFor="menu-description" className="text-sm font-medium">Describe your event</label>
                <span className="text-xs text-muted-foreground">{description.length}/800</span>
              </div>
              <Textarea
                id="menu-description"
                required
                minLength={20}
                maxLength={800}
                rows={4}
                placeholder="Tell us about the mood, timing, venue, favourite flavours, or anything guests will love."
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                className="min-h-28 resize-y"
              />
            </div>

            {errorMessage && <p role="alert" className="text-sm text-destructive">{errorMessage}</p>}
            {errorMessage && signedIn && <Link className="text-sm text-primary underline" to="/auth" search={{ returnTo: "menu" }}>Sign in again if your session has expired</Link>}

            {!sessionReady ? (
              <p className="text-sm text-muted-foreground">Checking your sign-in...</p>
            ) : sessionError ? (
              <p role="alert" className="text-sm text-destructive">Could not check your sign-in. Please reload the page and try again.</p>
            ) : !signedIn ? (
              <div className="grid gap-2">
                <p className="text-sm text-muted-foreground">Sign in or create an account and verify your email to use the menu planner.</p>
                <Button asChild size="lg"><Link to="/auth" search={{ returnTo: "menu" }}>Sign in or create account</Link></Button>
              </div>
            ) : (
              <Button type="submit" size="lg" disabled={!canSubmit || isGenerating} className="w-full bg-gradient-brand shadow-elegant hover:opacity-90">
                {isGenerating ? <><LoaderCircle className="animate-spin" /> Creating your menu</> : <><Sparkles /> Create my menu</>}
              </Button>
            )}
          </form>

          <div aria-live="polite" aria-busy={isGenerating} className="border-t bg-background/60 p-5 sm:p-8 lg:border-l lg:border-t-0">
            {isGenerating ? (
              <div className="flex min-h-72 flex-col items-center justify-center text-center">
                <LoaderCircle className="h-9 w-9 animate-spin text-primary" />
                <p className="mt-4 font-medium">Putting your menu together</p>
              </div>
            ) : plan ? (
              <PlanView
                plan={plan}
                selectedIndex={selectedIndex}
                onSelect={selectOption}
                items={draftItems}
                onItemsChange={setDraftItems}
                onApply={applyMenu}
              />
            ) : (
              <div className="flex min-h-72 flex-col items-center justify-center text-center">
                <span className="grid h-14 w-14 place-items-center rounded-full bg-secondary text-primary">
                  <ChefHat className="h-7 w-7" />
                </span>
                <p className="mt-4 font-display text-xl font-semibold">Your menu concept</p>
                <p className="mt-2 max-w-xs text-sm text-muted-foreground">A fresh idea for the table, shaped around your guests.</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

function PlanView({ plan, selectedIndex, onSelect, items, onItemsChange, onApply }: {
  plan: PlanState;
  selectedIndex: number;
  onSelect: (index: number) => void;
  items: MenuItemDraft[];
  onItemsChange: (items: MenuItemDraft[]) => void;
  onApply: () => void;
}) {
  const option = plan.options[selectedIndex];
  const usableCount = items.filter((item) => item.name.trim().length > 0).length;

  function updateItem(index: number, patch: Partial<MenuItemDraft>) {
    onItemsChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }

  if (!option) return null;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase text-primary">Your menu options</p>
        <span className="rounded-full bg-secondary px-3 py-1 text-sm font-semibold text-secondary-foreground">{option.mealFormat}</span>
      </div>

      {plan.source === "standard" && (
        <p className="mt-3 rounded-lg bg-secondary/70 p-3 text-sm text-muted-foreground">
          The AI planner is unavailable right now, so these are standard menus. Your event description was not analysed. Edit the items below to match your event.
        </p>
      )}

      <div role="group" aria-label="Menu options" className="mt-4 grid gap-2 sm:grid-cols-3">
        {plan.options.map((item, index) => (
          <button
            key={`${item.headline}-${index}`}
            type="button"
            aria-pressed={index === selectedIndex}
            onClick={() => onSelect(index)}
            className={`rounded-lg border p-3 text-left text-sm transition ${index === selectedIndex ? "border-primary bg-primary/5 font-semibold" : "hover:bg-secondary/60"}`}
          >
            Option {index + 1}
            <span className="mt-1 block text-xs font-normal text-muted-foreground">{item.headline}</span>
          </button>
        ))}
      </div>

      <h3 className="mt-5 text-xl font-bold">{option.headline}</h3>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{option.summary}</p>

      <div className="mt-5 flex items-center justify-between gap-3">
        <h4 className="text-sm font-semibold">Menu items ({usableCount})</h4>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={items.length >= MAX_MENU_ITEMS}
          onClick={() => onItemsChange([...items, { course: "Main", name: "", description: "" }])}
        >
          <Plus /> Add item
        </Button>
      </div>
      <ul className="mt-3 space-y-2">
        {items.map((item, index) => (
          <li key={index} className="grid gap-2 rounded-lg border p-2 sm:grid-cols-[8.5rem_minmax(0,1fr)_auto]">
            <Select value={item.course} onValueChange={(value) => updateItem(index, { course: value })}>
              <SelectTrigger aria-label={`Course for item ${index + 1}`}><SelectValue /></SelectTrigger>
              <SelectContent>
                {COURSE_OPTIONS.map((course) => <SelectItem key={course} value={course}>{course}</SelectItem>)}
              </SelectContent>
            </Select>
            <Input
              aria-label={`Dish name for item ${index + 1}`}
              maxLength={100}
              placeholder="Dish name"
              value={item.name}
              onChange={(event) => updateItem(index, { name: event.target.value })}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Remove item ${index + 1}`}
              onClick={() => onItemsChange(items.filter((_, i) => i !== index))}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </li>
        ))}
      </ul>

      <div className="mt-5 grid gap-5 sm:grid-cols-2">
        <NoteList title="Dietary notes" notes={option.dietaryNotes} />
        <NoteList title="Planning notes" notes={option.practicalNotes} />
      </div>

      <div className="mt-5 rounded-lg bg-secondary/70 p-4">
        <p className="text-sm font-semibold">Budget guidance</p>
        <p className="mt-1 text-sm text-muted-foreground">{option.budgetGuidance}</p>
      </div>

      <Button type="button" variant="outline" className="mt-5 w-full" disabled={usableCount === 0} onClick={onApply}>
        Apply choices to price estimate <ArrowRight />
      </Button>
      {usableCount === 0 && <p className="mt-2 text-xs text-destructive">Add at least one dish to apply this menu.</p>}
      <p className="mt-3 text-xs text-muted-foreground">Menu ideas are suggestions. Confirm availability and allergy handling with the caterer.</p>
    </div>
  );
}

function NoteList({ title, notes }: { title: string; notes: string[] }) {
  return (
    <div>
      <h4 className="text-sm font-semibold">{title}</h4>
      <ul className="mt-2 space-y-2 text-sm text-muted-foreground">
        {notes.map((note, index) => <li key={`${note}-${index}`} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{note}</li>)}
      </ul>
    </div>
  );
}
