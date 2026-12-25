# Dayble Calendar
A fast, customizable calendar for Obsidian that stores events as monthly JSON files directly inside your vault. Fully tweakable with colors, effects, and animations.

| ![](assets/banner.gif) | ![](assets/mobile-day.png) |
|------------------------|----------------------------|

Dayble Calendar is non-intrusive. Events never appear in daily notes, so your notes stay clean. You can attach Markdown links to events and jump straight to related notes.

This plugin is based on a customizable calendar I originally built as a [website](https://kazi-aidah.github.io/Aidah-s-Calendar/), now rebuilt to live directly inside Obsidian.


## Event Categories
Style a Category once with colors, effects, and animations,

![](assets/section-event-categories.png)

then assign that styling to events right from the same modal.

![](assets/modal-add-event.png)

Hide a category's events from the calendar with the **Filter categories** button in the header — uncheck any categories you don't want to see (all are shown by default), and use **All**/**None** to reset.


## Triggers
Create triggers that match text in an event’s title or description. Triggers can automatically apply an Event Category and Event Color (from your custom color groups).

![](assets/section-triggers.png)


## States
States let you add icons and labels that appear in the context menu as “Set as [state]”. Each state can also define its own Event Color, effects, and animations.

![](assets/section-states.png)

## Colors
Add your own colors. Events using Category Styling can use your custom palette.

![](assets/section-colors.png)

You can drag to reorder colors.

Color swatches are picked from the palette dialog in the Add Event modal, alongside the icon and category pickers.


## Completed Event Display
When an event is marked complete, you can choose what happens:
- Nothing  
- Hide  
- Strikethrough  
- Change Color  

The Completed Events Opacity slider controls how transparent completed events appear (1.0 keeps them at full opacity).

You can also set a default event color (for example: red for todo, green for complete).

![](assets/mark-complete.png)


## Event Behavior
If animations feel overwhelming, enable “Only animate today’s events”.

![](assets/only-animate-today.gif)

You can use Markdown, HTML, and image embeds inside an event to recognize it at a glance.

![](assets/event-image.png)


## Repeating Events
Events can repeat daily, weekly, monthly, or yearly with an interval, an optional end date, and repeat times. Monthly repeats can use a day of the month (short months fall back to their last day) or selected weekdays; yearly repeats store their own month and day.

Editing or deleting a repeating event asks whether to apply the change to **this occurrence only**, **this and future events**, or **all events**. A single edited occurrence becomes a standalone event, so later series edits don't overwrite it.

## Show Only Pinned Events
In Month, Week, Agenda, List, and Timeline views, you can choose to show only pinned events.  
3 Day and Day views don’t include this option since they focus on specific time blocks.


## View Modes

### Month View
Supports both normal and long events. When long events are stacked, the gaps between the stacking of events are not perfect but it is fully usable.

### Week View
Like Month view, but focused on a single week. You can enable “Weekly Notes” to add a small textarea for reminders or quick notes.

### 3 Day View
Shows a timetable-style layout with three columns. Use the `<` `>` buttons to move between dates for precise control. The current time label appears here, and you can adjust the opacity of past events from the Interface section in settings.

You can click on the day date to add an all day event, or just drag your normal events into the all day section.
![](assets/click-date.gif)

### Day View
A timetable for a single day. Day Split mode is great if you prefer separate morning and afternoon sections instead of one long scrollable column.

You can also select time period using the time column.
![](assets/select-by-time.gif)

### Agenda View
Displays events in a list. If “Only show pinned events in Agenda view” is enabled, you’ll see just the important stuff, no clutter.

### List View
Shows the current week on top with the current date selected. Below it is a numbered list of the selected day’s events. Click another day in the week strip to switch days. Drag an event’s handle (or focus the handle and use the arrow keys) to reorder the list; your manual order is saved per day and takes priority over sorting by time.

### Timeline View
A Gantt-style layout for the current month. Event titles sit in rows on the left while horizontal bars span the days each event covers, including multi-day events. Drag a bar left or right to move the event to other days, or drag the left or right edge of a bar (or use the arrow keys on a focused edge handle) to change its start or end date. Click a day number in the header to add an event on that day, or click an event or its bar to open it. Use the navigation arrows to move month by month. Pick any days of the week as weekends under Settings → General → Weekend days.

### Switching Between Views
Scroll on the Month/Week/3Day/Day/Agenda/List/Timeline dropdown to quickly cycle between views.

![](assets/view-cycle.gif)


## Holder
Dayble Calendar includes a Holder on the left by default. It’s a space for events without a date.

![](assets/holder.gif)

## Mobile Support
Dayble Calendar is mobile-friendly. You can use it on your phone to add events or view the calendar.
But it’s not as easy to use as the desktop version. Dragging events does not work on mobile, selecting by dragging multiple time cells do not work either. I personally end up using the Add Event modal to add events. In the future, I will try to add touch support for these features.

## Why “Dayble”?
**Day** + Ta**ble** = Dayble.

My original idea for this plugin was to have two panes in one tab: one showing the Day View with time blocks, and the other featuring today’s daily note.

While building it, I realized that setup wasn’t all that useful. So I brought my old (but very customizable) calendar concept here instead.


## Data Storage
Dayble Calendar stores its data as plain JSON files inside your vault:
- Event data is split across monthly files (for example `2026January.json`) in your configured storage folder.
- The holder list is stored in `holder.json` in the same folder.
- Plugin settings are stored in Obsidian's plugin data file (`data.json`), including the saved manual event order for the List view.

Everything stays local in your vault. You can back up or version these files like any other note.

## Network Use
Dayble Calendar works fully offline. The only network request is made when you manually open the Changelog modal: it fetches release notes from the GitHub Releases API (`https://api.github.com/repos/Kazi-Aidah/dayble-calendar/releases`). No telemetry, analytics, or background requests are sent.

## Installation
Dayble Calendar isn’t available in the Obsidian Community Plugins yet, so you’ll need to install it manually.

1. Download `main.js`, `styles.css`, and `manifest.json` from Releases  
   https://github.com/Kazi-Aidah/dayble-calendar/releases

2. In your `VAULTNAME/.obsidian/plugins/` folder, create a new folder called `dayble-calendar`.

3. Place the downloaded files inside that folder.

Close and reopen Obsidian (or reload plugins from the Community Plugins tab). 
Dayble Calendar should now appear in your **Installed Plugins** list.


## Feedback or Feature Requests
Found a bug or want a new feature? Open an issue here:  
https://github.com/Kazi-Aidah/dayble-calendar/issues/new

---
## **Customization using CSS Snippets**
### Current Time Label
Use `.dayble-current-time-line` and `.dayble-current-time-label` for CSS Snippets to customize the current time indicator.

### None event color blending issue
If the "None" event color blends into the background in Day View, you can change it by adding a CSS snippet:

```
:root {
    --dayble-focus-event-default-bg: darkgreen;
    --dayble-focus-event-default-text: yellow;
    --dayble-focus-event-default-border: orange;
}
```

### Hide "ALL DAY" text in 3 Day View
Use this:
```
.dayble-3day-all-day-spacer {
    display: none !important;
}
```

