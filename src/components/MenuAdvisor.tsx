import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, Check, ChefHat, LoaderCircle, Sparkles } from "lucide-react";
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
import { DIETS, EVENT_TYPES, type Diet, type EventType, type Quote } from "@/lib/pricing";
import { recommendMenu, type MenuRecommendation } from "@/lib/menu-advisor.functions";

type MenuAdvisorProps = {
  onApplyRecommendation: (selection: Quote) => void;
};

function isEventType(value: string): value is EventType {
  return EVENT_TYPES.some((eventType) => eventType === value);
}

function isDiet(value: string): value is Diet {
  return DIETS.some((diet) => diet === value);
}

export function MenuAdvisor({ onApplyRecommendation }: MenuAdvisorProps) {
  const requestRecommendation = useServerFn(recommendMenu);
  const [eventType, setEventType] = useState<EventType>("Corporate Lunch");
  const [guestCount, setGuestCount] = useState("100");
  const [diet, setDiet] = useState<Diet>("Pure Veg");
  const [budgetPerPerson, setBudgetPerPerson] = useState("");
  const [dietaryNeeds, setDietaryNeeds] = useState("");
  const [description, setDescription] = useState("");
  const [recommendation, setRecommendation] = useState<MenuRecommendation | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);

  const guests = Number(guestCount);
  const budget = budgetPerPerson.trim() === "" ? null : Number(budgetPerPerson);
  const canSubmit = description.trim().length >= 20
    && Number.isInteger(guests)
    && guests >= 20
    && guests <= 5000
    && (budget === null || (Number.isFinite(budget) && budget >= 100 && budget <= 10000));

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || isGenerating) return;

    setIsGenerating(true);
    setErrorMessage(null);

    try {
      const result = await requestRecommendation({
        data: {
          eventType,
          guests,
          diet,
          budgetPerPerson: budget,
          dietaryNeeds,
          description,
        },
      });

      if (result.success) {
        setRecommendation(result.recommendation);
      } else {
        setErrorMessage(result.error);
      }
    } catch {
      setErrorMessage("The menu planner could not finish this request. Your details are still here; please try again later.");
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

            <Button type="submit" size="lg" disabled={!canSubmit || isGenerating} className="w-full bg-gradient-brand shadow-elegant hover:opacity-90">
              {isGenerating ? <><LoaderCircle className="animate-spin" /> Creating your menu</> : <><Sparkles /> Create my menu</>}
            </Button>
          </form>

          <div aria-live="polite" aria-busy={isGenerating} className="border-t bg-background/60 p-5 sm:p-8 lg:border-l lg:border-t-0">
            {isGenerating ? (
              <div className="flex min-h-72 flex-col items-center justify-center text-center">
                <LoaderCircle className="h-9 w-9 animate-spin text-primary" />
                <p className="mt-4 font-medium">Putting your menu together</p>
              </div>
            ) : recommendation ? (
              <RecommendationView
                recommendation={recommendation}
                onApply={() => onApplyRecommendation({
                  eventType,
                  guests,
                  diet,
                  format: recommendation.mealFormat,
                })}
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

function RecommendationView({ recommendation, onApply }: { recommendation: MenuRecommendation; onApply: () => void }) {
  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase text-primary">Your menu concept</p>
          <h3 className="mt-2 text-2xl font-bold">{recommendation.headline}</h3>
        </div>
        <span className="rounded-full bg-secondary px-3 py-1 text-sm font-semibold text-secondary-foreground">{recommendation.mealFormat}</span>
      </div>
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{recommendation.summary}</p>

      <ul className="mt-5 divide-y border-y">
        {recommendation.menu.map((item, index) => (
          <li key={`${item.course}-${item.name}-${index}`} className="grid grid-cols-[5.25rem_minmax(0,1fr)] gap-3 py-3">
            <span className="pt-0.5 text-xs font-semibold uppercase text-primary">{item.course}</span>
            <div className="min-w-0">
              <p className="font-semibold">{item.name}</p>
              <p className="mt-1 text-sm text-muted-foreground">{item.description}</p>
            </div>
          </li>
        ))}
      </ul>

      <div className="mt-5 grid gap-5 sm:grid-cols-2">
        <div>
          <h4 className="text-sm font-semibold">Dietary notes</h4>
          <ul className="mt-2 space-y-2 text-sm text-muted-foreground">
            {recommendation.dietaryNotes.map((note, index) => <li key={`${note}-${index}`} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{note}</li>)}
          </ul>
        </div>
        <div>
          <h4 className="text-sm font-semibold">Planning notes</h4>
          <ul className="mt-2 space-y-2 text-sm text-muted-foreground">
            {recommendation.practicalNotes.map((note, index) => <li key={`${note}-${index}`} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{note}</li>)}
          </ul>
        </div>
      </div>

      <div className="mt-5 rounded-lg bg-secondary/70 p-4">
        <p className="text-sm font-semibold">Budget guidance</p>
        <p className="mt-1 text-sm text-muted-foreground">{recommendation.budgetGuidance}</p>
      </div>

      <Button type="button" variant="outline" className="mt-5 w-full" onClick={onApply}>
        Apply choices to price estimate <ArrowRight />
      </Button>
      <p className="mt-3 text-xs text-muted-foreground">Menu ideas are suggestions. Confirm availability and allergy handling with the kitchen.</p>
    </div>
  );
}