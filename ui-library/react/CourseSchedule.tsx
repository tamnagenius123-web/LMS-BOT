export type ScheduleEvent = {
  id: string;
  title: string;
  subject: string;
  day: 0 | 1 | 2 | 3; // Mon–Thu in the demo grid
  startHour: number;
  endHour: number;
};

/**
 * Original class-schedule dashboard for an LMS.
 * Visual structure inspired by @uiuxjosh
 * https://x.com/uiuxjosh/status/2117322840060162172
 * This is not a reconstruction of that design’s assets or brand.
 */
export function CourseSchedule({
  events,
  title = "Weekly schedule",
}: {
  events: ScheduleEvent[];
  title?: string;
}) {
  const days = ["Mon", "Tue", "Wed", "Thu"];
  return (
    <section className="lms-schedule" aria-label={title}>
      <header>
        <h2>{title}</h2>
      </header>
      <div className="lms-week">
        {days.map((d, i) => (
          <div key={d} className="lms-day">
            <h3>{d}</h3>
            {events
              .filter((e) => e.day === i)
              .map((e) => (
                <article
                  key={e.id}
                  className="lms-event"
                  data-subject={e.subject}
                  style={{
                    top: `${(e.startHour - 7) * 48}px`,
                    height: `${(e.endHour - e.startHour) * 48}px`,
                  }}
                >
                  <strong>{e.title}</strong>
                  <span>
                    {e.startHour}:00 – {e.endHour}:00
                  </span>
                </article>
              ))}
          </div>
        ))}
      </div>
    </section>
  );
}
