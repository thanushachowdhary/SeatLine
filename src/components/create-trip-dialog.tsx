import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";

const tripSchema = z.object({
  name: z.string().trim().min(1, "Give the event a name.").max(120),
  venue: z.string().trim().min(1, "Say where the event takes place.").max(120),
  departsAt: z
    .string()
    .min(1, "Choose a date and time.")
    .refine((value) => new Date(value).getTime() > Date.now(), "The event must be in the future."),
  capacity: z.coerce
    .number()
    .int("Seats must be a whole number.")
    .min(1, "An event needs at least 1 seat.")
    .max(500, "An event can have at most 500 seats."),
  maxPerHold: z.coerce
    .number()
    .int("This must be a whole number.")
    .min(1, "At least 1 seat per person.")
    .max(10, "At most 10 seats per person."),
});

function tomorrowEvening(): string {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  date.setHours(19, 0, 0, 0);
  const pad = (n: number) => n.toString().padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T19:00`;
}

export function CreateTripDialog({ organiserId }: { organiserId: string }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(() => ({
    name: "",
    venue: "",
    departsAt: tomorrowEvening(),
    capacity: "40",
    maxPerHold: "6",
  }));
  const [problem, setProblem] = useState<string | null>(null);

  const createTrip = useMutation({
    mutationFn: async (input: z.infer<typeof tripSchema>) => {
      const { error } = await supabase.from("trips").insert({
        organiser_id: organiserId,
        name: input.name,
        venue: input.venue,
        departs_at: new Date(input.departsAt).toISOString(),
        capacity: input.capacity,
        max_seats_per_hold: Math.min(input.maxPerHold, input.capacity),
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["trips"] });
      toast.success("Event created.");
      setOpen(false);
      setForm((f) => ({ ...f, name: "", venue: "" }));
    },
    onError: (error: Error) => setProblem(error.message),
  });

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = tripSchema.safeParse(form);
    if (!parsed.success) {
      setProblem(parsed.error.issues[0]?.message ?? "Please check the form.");
      return;
    }
    setProblem(null);
    createTrip.mutate(parsed.data);
  }

  const field = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      setForm((f) => ({ ...f, [key]: e.target.value })),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus />
          Create event
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create an event</DialogTitle>
          <DialogDescription>
            The number of seats is fixed once the event is created.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="trip-name">Event name</Label>
            <Input id="trip-name" placeholder="Indie night live" maxLength={120} {...field("name")} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="trip-venue">Venue</Label>
            <Input id="trip-venue" placeholder="Town Hall, Bengaluru" maxLength={120} {...field("venue")} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="trip-departs">Date and time</Label>
            <Input id="trip-departs" type="datetime-local" {...field("departsAt")} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="trip-capacity">Number of seats</Label>
              <Input
                id="trip-capacity"
                type="number"
                inputMode="numeric"
                min={1}
                max={500}
                {...field("capacity")}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="trip-max">Most seats per person</Label>
              <Input
                id="trip-max"
                type="number"
                inputMode="numeric"
                min={1}
                max={10}
                {...field("maxPerHold")}
              />
            </div>
          </div>
          {problem && (
            <p role="alert" className="text-sm text-destructive">
              {problem}
            </p>
          )}
          <DialogFooter>
            <Button type="submit" disabled={createTrip.isPending}>
              Create event
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
