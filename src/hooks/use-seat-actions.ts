import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import { confirmKeyFor } from "@/lib/seat-rules";

function showError(error: Error) {
  toast.error(error.message);
}

/** Hold, confirm and cancel actions. Every one refreshes seat counts and the user's own lists. */
export function useSeatActions() {
  const queryClient = useQueryClient();
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["trips"] }),
      queryClient.invalidateQueries({ queryKey: ["mine"] }),
    ]);

  const placeHold = useMutation({
    mutationFn: async (input: { tripId: string; seatNumbers: number[] }) => {
      const { data, error } = await supabase.rpc("place_hold", {
        _trip_id: input.tripId,
        _seat_numbers: input.seatNumbers,
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => toast.success("Seats held for 2 minutes. Confirm to keep them."),
    onError: showError,
    onSettled: refresh,
  });

  const confirmHold = useMutation({
    mutationFn: async (holdId: string) => {
      const { data, error } = await supabase.rpc("confirm_hold", {
        _hold_id: holdId,
        _idempotency_key: confirmKeyFor(holdId, window.localStorage),
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: () => toast.success("Booking confirmed."),
    onError: showError,
    onSettled: refresh,
  });

  const cancelHold = useMutation({
    mutationFn: async (holdId: string) => {
      const { error } = await supabase.rpc("cancel_hold", { _hold_id: holdId });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => toast("Seats released."),
    onError: showError,
    onSettled: refresh,
  });

  const cancelBooking = useMutation({
    mutationFn: async (bookingId: string) => {
      const { error } = await supabase.rpc("cancel_booking", { _booking_id: bookingId });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => toast("Booking cancelled. The seats are available again."),
    onError: showError,
    onSettled: refresh,
  });

  return { placeHold, confirmHold, cancelHold, cancelBooking };
}
