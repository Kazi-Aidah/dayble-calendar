export interface EventRecurrence {
    type: 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';
    interval?: number;
    daysOfWeek?: number[];
    monthDate?: number;
    /** Month (1-12) for yearly rules. Falls back to the anchor month for legacy events. */
    month?: number;
    startDate?: string;
    endDate?: string;
    monthlyMode?: 'days' | 'date';
    exceptions?: string[]; // occurrence dates that were deleted individually (YYYY-MM-DD)
}

export type RecurrenceEditScope = 'occurrence' | 'future' | 'all';

/**
 * Corner shapes shared by events and day cells (drives the CSS corner-shape property).
 * Values are the spec keywords; `square` renders as the "Sharp" option.
 */
export type DaybleShape = 'square' | 'round' | 'squircle' | 'scoop' | 'bevel' | 'notch';

export interface DaybleEvent {
    id: string;
    title: string;
    date?: string;
    startDate?: string;
    endDate?: string;
    time?: string;
    description?: string;
    icon?: string;
    completed?: boolean;
    pinned?: boolean;
    color?: string; // user-set color (hex)
    textColor?: string; // user-set text color (hex)
    colorName?: string; // swatch name
    categoryId?: string;
    stateId?: string;
    effect?: string;
    animation?: string;
    animation2?: string;
    recurrence?: EventRecurrence;
    isOccurrence?: boolean;
    settings?: {
        titleAlign?: 'left' | 'center' | 'right' | 'center-left';
        descAlign?: 'left' | 'center' | 'right' | 'center-left';
        layout?: string;
    };
}

export interface EventCategory {
    id: string;
    name: string;
    bgColor: string;
    textColor: string;
    colorName?: string;
    effect: string;
    animation: string;
    animation2: string;
    icon?: string;
}

export interface EventState {
    id: string;
    name: string;
    icon: string;
    colorName: string;
    effect: string;
    animation: string;
    animation2: string;
    categoryId?: string;
}

export interface DaybleSettings {
    weekStartDay: number;
    entriesFolder: string;
    iconPlacement?: 'left' | 'left-top' | 'left-bottom' | 'right' | 'right-top' | 'right-bottom' | 'none' | 'hidden' | 'top' | 'top-left' | 'top-right' | 'bottom' | 'bottom-left' | 'bottom-right';
    eventTitleAlign?: 'left' | 'center' | 'right' | 'center-left';
    eventDescAlign?: 'left' | 'center' | 'right' | 'center-left';
    agendaIconPlacement?: 'inherit' | 'left' | 'left-top' | 'left-bottom' | 'right' | 'right-top' | 'right-bottom' | 'none' | 'hidden' | 'top' | 'top-left' | 'top-right' | 'bottom' | 'bottom-left' | 'bottom-right';
    agendaTitleAlign?: 'inherit' | 'left' | 'center' | 'right' | 'center-left';
    agendaDescAlign?: 'inherit' | 'left' | 'center' | 'right' | 'center-left';
    agendaIconGap?: number; // px, undefined inherits eventIconGap
    agendaIconSize?: number; // px, undefined inherits eventIconSize
    agendaBorderRadius?: number; // px, undefined inherits eventBorderRadius
    agendaShape?: DaybleShape; // undefined inherits eventShape
    dayIconPlacement?: 'inherit' | 'left' | 'left-top' | 'left-bottom' | 'right' | 'right-top' | 'right-bottom' | 'none' | 'hidden' | 'top' | 'top-left' | 'top-right' | 'bottom' | 'bottom-left' | 'bottom-right';
    dayTitleAlign?: 'inherit' | 'left' | 'center' | 'right' | 'center-left';
    dayDescAlign?: 'inherit' | 'left' | 'center' | 'right' | 'center-left';
    dayIconGap?: number; // px, undefined inherits eventIconGap
    dayIconSize?: number; // px, undefined inherits eventIconSize
    dayBorderRadius?: number; // px, undefined inherits eventBorderRadius
    dayShape?: DaybleShape; // undefined inherits eventShape
    weekIconPlacement?: 'inherit' | 'left' | 'left-top' | 'left-bottom' | 'right' | 'right-top' | 'right-bottom' | 'none' | 'hidden' | 'top' | 'top-left' | 'top-right' | 'bottom' | 'bottom-left' | 'bottom-right';
    weekTitleAlign?: 'inherit' | 'left' | 'center' | 'right' | 'center-left';
    weekDescAlign?: 'inherit' | 'left' | 'center' | 'right' | 'center-left';
    weekIconGap?: number; // px, undefined inherits eventIconGap
    weekIconSize?: number; // px, undefined inherits eventIconSize
    weekBorderRadius?: number; // px, undefined inherits eventBorderRadius
    weekShape?: DaybleShape; // undefined inherits eventShape
    listIconPlacement?: 'inherit' | 'left' | 'left-top' | 'left-bottom' | 'right' | 'right-top' | 'right-bottom' | 'none' | 'hidden' | 'top' | 'top-left' | 'top-right' | 'bottom' | 'bottom-left' | 'bottom-right';
    listTitleAlign?: 'inherit' | 'left' | 'center' | 'right' | 'center-left';
    listDescAlign?: 'inherit' | 'left' | 'center' | 'right' | 'center-left';
    listIconGap?: number; // px, undefined inherits eventIconGap
    listIconSize?: number; // px, undefined inherits eventIconSize
    listBorderRadius?: number; // px, undefined inherits eventBorderRadius
    listShape?: DaybleShape; // undefined inherits eventShape
    timelineIconPlacement?: 'inherit' | 'left' | 'left-top' | 'left-bottom' | 'right' | 'right-top' | 'right-bottom' | 'none' | 'hidden' | 'top' | 'top-left' | 'top-right' | 'bottom' | 'bottom-left' | 'bottom-right';
    timelineTitleAlign?: 'inherit' | 'left' | 'center' | 'right' | 'center-left';
    timelineDescAlign?: 'inherit' | 'left' | 'center' | 'right' | 'center-left';
    timelineIconGap?: number; // px, undefined inherits eventIconGap
    timelineIconSize?: number; // px, undefined inherits eventIconSize
    timelineBorderRadius?: number; // px, undefined inherits eventBorderRadius
    timelineShape?: DaybleShape; // undefined inherits eventShape
    agendaFilter?: 'all' | 'today' | 'upcoming';
    hiddenViews?: Array<'Month' | 'Week' | '3day' | 'Day' | 'Agenda' | 'List' | 'Timeline'>;
    eventTitleFontSize?: number; // em, font size of event titles
    eventDescFontSize?: number; // em, font size of event descriptions
    eventDescOpacity?: number; // 0-1, opacity of event descriptions
    showEventTimeAsDescription?: boolean; // display the event time range in the description area
    timeFormat?: '24h' | '12h' | 'system';
    holderOpen?: boolean;
    holderWidth?: number; // in pixels
    weeklyNotesHeight?: number; // in pixels
    eventCategories?: EventCategory[];
    hiddenEventCategories?: string[]; // category ids deselected in the header filter (empty = all visible)
    preferUserColors?: boolean; // prefer user-set event colors over category colors
    eventBgOpacity?: number; // 0-1, controls background opacity
    eventBorderWidth?: number; // 0-5px, controls border thickness
    eventBorderRadius?: number; // px, controls border radius
    eventBorderOpacity?: number; // 0-1, controls border color opacity (for colored events)
    eventShape?: DaybleShape; // corner shape of events
    dayCellShape?: DaybleShape; // corner shape of day cells
    dayCellRadius?: number; // px, controls day cell border radius
    dayCellPadding?: number; // px, legacy single day cell padding fallback
    dayCellPaddingVertical?: number; // px, controls day cell vertical padding
    dayCellPaddingHorizontal?: number; // px, controls day cell horizontal padding
    eventVerticalPadding?: number; // px, controls event vertical padding
    eventHorizontalPadding?: number; // px, controls event horizontal padding
    eventIconGap?: number; // px, space between the event icon and its text
    eventIconSize?: number; // px, size of event icons
    onlyAnimateToday?: boolean;
    completeBehavior?: 'none' | 'strikethrough' | 'hide' | 'color';
    completeColor?: string;
    completeOpacity?: number; // 0.1-1, opacity applied to completed events
    customSwatchesEnabled?: boolean;
    replaceDefaultSwatches?: boolean;
    swatches?: { name: string, color: string, textColor?: string }[];
    userCustomSwatches?: { name: string, color: string, textColor?: string }[];
    defaultColorsFolded?: boolean;
    customSwatchesFolded?: boolean;
    dayCellHeight?: number; // px, constant min/max height of day cells
    dayCellHeightMode?: 'fixed' | 'auto'; // month day cells: fixed height with scroll, or grow with events
    dayCellMaxHeight?: number; // px, legacy fallback for dayCellHeight
    dayCellMinWidth?: number;
    dayNumberOpacity?: number; // 0-1, opacity applied to day numbers in the calendar
    dayNumberAlign?: 'left' | 'center' | 'right'; // alignment of day numbers inside day headers
    holderPlacement?: 'left' | 'right' | 'hidden';
    calendarWeekActive?: boolean;
    calendarView?: 'Month' | 'Week' | '3day' | 'Day' | 'Agenda' | 'List' | 'Timeline';
    /** Per-date manual ordering for the List view (YYYY-MM-DD -> ordered base event ids). */
    listOrder?: Record<string, string[]>;
    triggers?: { id?: string, pattern: string, categoryId: string, color?: string, textColor?: string, colorName?: string, icon?: string }[];
    weeklyNotesEnabled?: boolean;
    scrollToCurrentTime?: boolean;
    showCurrentTimeLine?: boolean;
    todayModalSplitView?: boolean;
    quickAddForNewEvents?: boolean;
    openDailyNoteOnDateClick?: boolean;
    tooltipEnabled?: boolean;
    showCopyTextOption?: boolean;
    saveImageFolder?: string;
    onlyShowPinnedEventsMonth?: boolean;
    onlyShowPinnedEventsWeek?: boolean;
    onlyShowPinnedEventsAgenda?: boolean;
    onlyShowPinnedEventsList?: boolean;
    onlyShowPinnedEventsTimeline?: boolean;
    weekendDays?: number[]; // weekday indexes (0 = Sunday) shown as weekends
    defaultEventColorName?: string;
    eventStates?: EventState[];
    weekTitleFormat?: 'month_year' | 'week_number' | 'full_range' | 'short_range';
    dayTitleFormat?: string;
    threeDayTitleFormat?: 'month_year' | 'full_range' | 'short_range' | 'full_range_hyphen' | 'short_range_hyphen' | 'd_mmmm_range' | 'd_mmm_range';
    threeDayDateFormat?: string;
    agendaTitleFormat?: string;
    agendaDateFormat?: string;
    eventTimeFormat?: string; // moment format for times shown in descriptions
    dimPastEvents?: number;
    pastDateBehavior?: 'none' | 'hide-events' | 'show-image'; // legacy, migrated to the two toggles below
    pastDateShowImage?: boolean;
    pastDateHideEvents?: boolean;
    pastDateScope?: 'months' | 'weeks' | 'both';
    pastDateImages?: Record<string, string>;
    pastDateImageProperty?: string; // Daily Notes frontmatter property containing an image
    pastDateImagePlacement?: 'inline-top' | 'inline' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
    pastDateImageFit?: 'cover' | 'contain';
    pastDateImageMaxHeight?: number;
    pastDateShowAddButton?: boolean;
    soundMarkComplete?: string;
    soundNextEvent?: string;
    soundMarkCompleteName?: string;
    soundNextEventName?: string;
    enableFiveMinIntervals?: boolean;
    replaceHomepageWithSidecards?: boolean;
    disableTouchSupport?: boolean;
    mobileTwoColumnGrid?: boolean; // mobile (.is-mobile) or narrow (<=700px): lay month/week grid out in 2 columns and label dates with the weekday
    mobileDayDateFormat?: string; // moment format for those day numbers (e.g. 'ddd D' -> "SUN 1")
    durationPresets?: { label: string, minutes: number }[];
    hiddenCommands?: string[];
    prefillStartTimeOnTodayClick?: boolean;
}

export const DEFAULT_SETTINGS: DaybleSettings = {
    weekStartDay: 0,
    weekendDays: [0, 6],
    entriesFolder: '',
    iconPlacement: 'left-top',
    eventTitleAlign: 'left',
    eventDescAlign: 'left',
    agendaIconPlacement: 'inherit',
    agendaTitleAlign: 'inherit',
    agendaDescAlign: 'inherit',
    agendaFilter: 'all',
    hiddenViews: [],
    dayIconPlacement: 'inherit',
    dayTitleAlign: 'inherit',
    dayDescAlign: 'inherit',
    weekIconPlacement: 'inherit',
    weekTitleAlign: 'inherit',
    weekDescAlign: 'inherit',
    listIconPlacement: 'inherit',
    listTitleAlign: 'inherit',
    listDescAlign: 'inherit',
    timelineIconPlacement: 'inherit',
    timelineTitleAlign: 'inherit',
    timelineDescAlign: 'inherit',
    eventTitleFontSize: 0.9,
    eventDescFontSize: 0.85,
    eventDescOpacity: 0.8,
    showEventTimeAsDescription: false,
    timeFormat: '12h',
    holderOpen: true,
    weeklyNotesHeight: 200,
    preferUserColors: false,
    eventBgOpacity: 0.50,
    eventBorderWidth: 2,
    eventBorderRadius: 6,
    eventBorderOpacity: 0.25,
    eventShape: 'round',
    dayCellShape: 'round',
    dayCellRadius: 8,
    dayCellPadding: 8,
    dayCellPaddingVertical: 8,
    dayCellPaddingHorizontal: 8,
    eventVerticalPadding: 8,
    eventHorizontalPadding: 12,
    eventIconGap: 6,
    eventIconSize: 16,
    onlyAnimateToday: false,
    completeBehavior: 'none',
    completeColor: '',
    completeOpacity: 0.6,
    customSwatchesEnabled: false,
    replaceDefaultSwatches: false,
    defaultColorsFolded: true,
    customSwatchesFolded: false,
    dayCellHeight: 160,
    dayCellHeightMode: 'fixed',
    dayCellMaxHeight: 0,
    dayCellMinWidth: 0,
    dayNumberOpacity: 1,
    dayNumberAlign: 'left',
    holderPlacement: 'left',
    calendarWeekActive: false,
    calendarView: 'Month',
    listOrder: {},
    weeklyNotesEnabled: false,
    scrollToCurrentTime: true,
    showCurrentTimeLine: true,
    todayModalSplitView: true,
    quickAddForNewEvents: false,
    openDailyNoteOnDateClick: true,
    tooltipEnabled: true,
    showCopyTextOption: false,
    saveImageFolder: '',
    onlyShowPinnedEventsMonth: false,
    onlyShowPinnedEventsWeek: false,
    onlyShowPinnedEventsAgenda: false,
    onlyShowPinnedEventsList: false,
    onlyShowPinnedEventsTimeline: false,
    defaultEventColorName: '',
    eventStates: [],
    weekTitleFormat: 'month_year',
    dayTitleFormat: 'dddd, D MMMM',
    threeDayTitleFormat: 'full_range',
    threeDayDateFormat: 'ddd D',
    agendaTitleFormat: 'MMMM YYYY',
    agendaDateFormat: 'dddd, D MMMM',
    eventTimeFormat: 'h:mma',
    dimPastEvents: 0.75,
    pastDateBehavior: 'none',
    pastDateShowImage: false,
    pastDateHideEvents: false,
    pastDateScope: 'months',
    pastDateImages: {},
    pastDateImageProperty: '',
    pastDateImagePlacement: 'inline',
    pastDateImageFit: 'cover',
    pastDateImageMaxHeight: 80,
    pastDateShowAddButton: true,
    soundMarkComplete: '',
    soundNextEvent: '',
    soundMarkCompleteName: '',
    soundNextEventName: '',
    enableFiveMinIntervals: true,
    replaceHomepageWithSidecards: false,
    disableTouchSupport: false,
    mobileTwoColumnGrid: true,
    mobileDayDateFormat: 'ddd D',
    durationPresets: [
        { label: '1m', minutes: 1 },
        { label: '3m', minutes: 3 },
        { label: '5m', minutes: 5 },
        { label: '10m', minutes: 10 },
        { label: '15m', minutes: 15 },
        { label: '20m', minutes: 20 },
        { label: '25m', minutes: 25 },
        { label: '30m', minutes: 30 },
        { label: '45m', minutes: 45 },
        { label: '1h', minutes: 60 },
        { label: '1h 30m', minutes: 90 },
        { label: '2h', minutes: 120 },
        { label: '3h', minutes: 180 },
        { label: '4h', minutes: 240 },
        { label: '6h', minutes: 360 },
        { label: '8h', minutes: 480 },
        { label: '12h', minutes: 720 },
        { label: '1d', minutes: 1440 },
        { label: '2d', minutes: 2880 },
        { label: '3d', minutes: 4320 },
        { label: '5d', minutes: 7200 },
        { label: '7d', minutes: 10080 },
        { label: '14d', minutes: 20160 },
        { label: '30d', minutes: 43200 }
    ],
    hiddenCommands: [],
    prefillStartTimeOnTodayClick: false,
    swatches: [
        { name: 'Red',       color: '#952237', textColor: '#e9b7c1' },
        { name: 'Orange',    color: '#ae581e', textColor: '#eec7ad' },
        { name: 'Amber',     color: '#a97714', textColor: '#e8d7ad' },
        { name: 'Green',     color: '#1d9356', textColor: '#b2dbc8' },
        { name: 'Teal',      color: '#1d9993', textColor: '#a9d9d6' },
        { name: 'Blue',      color: '#24709f', textColor: '#b2d2ea' },
        { name: 'Dark Blue', color: '#25499d', textColor: '#b7c4ea' },
        { name: 'Indigo',    color: '#353597', textColor: '#c1c1ea' },
        { name: 'Purple',    color: '#5d33a1', textColor: '#d4c4ea' },
        { name: 'Violet',    color: '#77328e', textColor: '#e0c4ea' },
        { name: 'Magenta',   color: '#9d2383', textColor: '#eab3de' },
        { name: 'Hot Pink',  color: '#a42661', textColor: '#eab3cc' },
        { name: 'Brown',     color: '#653c26', textColor: '#d8c6bb' },
        { name: 'Gray',      color: '#515d6b', textColor: '#d5d9de' }
    ],
    userCustomSwatches: [],
    eventCategories: [],
    hiddenEventCategories: [],
    triggers: []
};
