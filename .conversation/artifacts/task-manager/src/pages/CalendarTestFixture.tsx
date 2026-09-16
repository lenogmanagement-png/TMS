/**
 * CalendarTestFixture – rendered only at /test/calendar.
 *
 * Renders the Calendar component in every visual state exercised by the
 * dark-mode visual-regression suite:
 *   • default (no selection)
 *   • single day selected
 *   • today highlighted (forced via `today` prop)
 *   • disabled days
 *   • range selection (start / middle / end)
 *   • month/year dropdown (captionLayout="dropdown")
 *
 * The page intentionally does NOT go through AuthGuard so the test runner
 * can reach it without a session.
 */

import { Calendar } from "@/components/ui/calendar";

// Pin a fixed reference date so screenshots are deterministic.
// August 2026 – this matches the project's "today" in tests.
const FIXED_TODAY = new Date(2026, 7, 15); // 15 Aug 2026

// A selected single day
const SELECTED_DAY = new Date(2026, 7, 20);

// Range: 10 Aug – 22 Aug 2026
const RANGE_FROM = new Date(2026, 7, 10);
const RANGE_TO = new Date(2026, 7, 22);

// Disabled: weekends in the month
function isWeekend(date: Date) {
  const d = date.getDay();
  return d === 0 || d === 6;
}

export default function CalendarTestFixture() {
  return (
    <div className="bg-background min-h-screen p-8">
      <h1 className="text-foreground mb-8 text-xl font-semibold">
        Calendar dark-mode test fixture
      </h1>

      <div className="flex flex-wrap gap-8">
        {/* 1 – Default (no selection) */}
        <section>
          <p className="text-muted-foreground mb-2 text-xs">Default</p>
          <Calendar today={FIXED_TODAY} />
        </section>

        {/* 2 – Single day selected */}
        <section>
          <p className="text-muted-foreground mb-2 text-xs">Selected day</p>
          <Calendar
            today={FIXED_TODAY}
            mode="single"
            selected={SELECTED_DAY}
          />
        </section>

        {/* 3 – Today highlighted (selected === today) */}
        <section>
          <p className="text-muted-foreground mb-2 text-xs">Today selected</p>
          <Calendar
            today={FIXED_TODAY}
            mode="single"
            selected={FIXED_TODAY}
          />
        </section>

        {/* 4 – Disabled days */}
        <section>
          <p className="text-muted-foreground mb-2 text-xs">Disabled (weekends)</p>
          <Calendar
            today={FIXED_TODAY}
            mode="single"
            disabled={isWeekend}
          />
        </section>

        {/* 5 – Range selection */}
        <section>
          <p className="text-muted-foreground mb-2 text-xs">Range selection</p>
          <Calendar
            today={FIXED_TODAY}
            mode="range"
            selected={{ from: RANGE_FROM, to: RANGE_TO }}
          />
        </section>

        {/* 6 – Month/year dropdown */}
        <section>
          <p className="text-muted-foreground mb-2 text-xs">Dropdown controls</p>
          <Calendar
            today={FIXED_TODAY}
            captionLayout="dropdown"
            startMonth={new Date(2020, 0)}
            endMonth={new Date(2030, 11)}
          />
        </section>
      </div>
    </div>
  );
}
