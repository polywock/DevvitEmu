/** Reddit's words for a request it won't take, and the field it's about where it names one. */
const bad = (text, field) => new Error(`3 INVALID_ARGUMENT: Bad request: ${text}${field ? `\nError in field: ${field}` : ""}`);
export function createWidgets({ world, holdHere }) {
    const styles = (req) => ({ backgroundColor: String(req.styles?.backgroundColor ?? ""), headerColor: String(req.styles?.headerColor ?? "") });
    /** A widget's name is something, and under thirty letters. Reddit says which it isn't. */
    const named = (req) => {
        const shortName = String(req.shortName ?? "");
        if (!shortName)
            throw bad("we need something here", "shortName");
        if (shortName.length > 30)
            throw bad("This field must be under 30 characters", "shortName");
        return shortName;
    };
    const found = (id) => {
        const widget = world.widgets.find((one) => one.id === id);
        if (!widget)
            throw bad("That widget doesn't exist", "widget_id");
        return widget;
    };
    /** What each kind of widget keeps of what it's sent, having refused what Reddit refuses. */
    const KINDS = {
        textarea(req) {
            if (!req.text)
                throw bad("we need something here", "text");
            return { text: String(req.text) };
        },
        button: (req) => ({ description: String(req.description ?? ""), buttons: (req.buttons ?? []).map((button) => ({ ...button })) }),
        image: (req) => ({ data: (req.data ?? []).map((image) => ({ ...image })) }),
        calendar: (req) => ({ googleCalendarId: String(req.googleCalendarId ?? ""), requiresSync: Boolean(req.requiresSync), configuration: { ...req.configuration } }),
        "community-list"(req) {
            // A subreddit that not everyone can see can't be listed, the widget's own included.
            const data = (req.data ?? []).map((name) => {
                const place = world.place(String(name).replace(/^r\//, ""));
                if (!place || place.subreddit.type === "private")
                    throw bad("Subreddit is unavailable", "subreddit");
                return { name: place.subreddit.name, prefixedName: `r/${place.subreddit.name}`, type: "subreddit", subscribers: place.subscribers.size, isNsfw: false, isSubscribed: false, iconUrl: "", communityIcon: "", children: [] };
            });
            return { data };
        },
        "post-flair"(req) {
            const display = String(req.display ?? "");
            if (display !== "list" && display !== "cloud")
                throw bad("that option is not valid", "display");
            return { display, order: [...(req.order ?? [])] };
        },
        custom(req) {
            // Reddit refused the one custom widget it was asked for, which had no images. One with images wasn't asked.
            if (!Array.isArray(req.imageData) || req.imageData.length === 0)
                throw bad("unexpected JSON structure", "imageData");
            return { text: String(req.text ?? ""), height: Number(req.height ?? 0), css: String(req.css ?? ""), imageData: req.imageData.map((image) => ({ ...image })), stylesheetUrl: "" };
        },
    };
    // Another subreddit's widgets can't be read or changed, and a call naming one is refused before anything else.
    const add = (kind) => async (req, metadata) => {
        holdHere(req.subreddit, metadata);
        const widget = { id: `widget_${world.nextId("widget")}`, kind, shortName: named(req), styles: styles(req), ...KINDS[kind](req) };
        // A new one goes below the ones there are.
        world.widgets.push(widget);
        world.record("reddit", `The app added a widget to the sidebar: ${widget.shortName}`, JSON.stringify(widget, null, 2));
        world.changed();
        return widget;
    };
    const update = (kind) => async (req, metadata) => {
        holdHere(req.subreddit, metadata);
        const widget = found(req.id);
        if (widget.kind !== kind)
            throw bad("that option is not valid", "kind");
        Object.assign(widget, { shortName: named(req), styles: styles(req), ...KINDS[kind](req) });
        world.record("reddit", `The app changed a widget in the sidebar: ${widget.shortName}`, JSON.stringify(widget, null, 2));
        world.changed();
        return widget;
    };
    /** A widget as it's listed. One of post flairs comes with the templates it names. */
    const listed = (widget) => ({
        buttons: [],
        data: [],
        imageData: [],
        mods: [],
        order: [],
        ...widget,
        templates: widget.kind === "post-flair"
            ? Object.fromEntries((widget.order ?? []).flatMap((id) => {
                const template = world.flairTemplates.get(id);
                return template ? [[id, { templateId: id, text: template.text, richtext: [], backgroundColor: template.backgroundColor, textColor: template.textColor, type: "text" }]] : [];
            }))
            : {},
    });
    const Widgets = {
        async GetWidgets(req, metadata) {
            holdHere(req.subreddit, metadata);
            const bare = world.subreddit.id.slice(3);
            return {
                layout: { idCardWidget: `widget_id-card-${bare}`, moderatorWidget: `widget_moderators-${bare}`, topbar: { order: [] }, sidebar: { order: world.widgets.map((widget) => widget.id) } },
                items: Object.fromEntries(world.widgets.map((widget) => [widget.id, listed(widget)])),
            };
        },
        AddTextAreaWidget: add("textarea"),
        AddButtonWidget: add("button"),
        AddImageWidget: add("image"),
        AddCalendarWidget: add("calendar"),
        AddCommunityListWidget: add("community-list"),
        AddPostFlairWidget: add("post-flair"),
        AddCustomWidget: add("custom"),
        UpdateTextAreaWidget: update("textarea"),
        UpdateButtonWidget: update("button"),
        UpdateImageWidget: update("image"),
        UpdateCalendarWidget: update("calendar"),
        UpdateCommunityListWidget: update("community-list"),
        UpdatePostFlairWidget: update("post-flair"),
        UpdateCustomWidget: update("custom"),
        async DeleteWidget(req, metadata) {
            holdHere(req.subreddit, metadata);
            const widget = found(req.id);
            world.widgets.splice(world.widgets.indexOf(widget), 1);
            world.record("reddit", `The app took a widget out of the sidebar: ${widget.shortName}`, undefined);
            world.changed();
            return {};
        },
        async OrderWidgets(req, metadata) {
            const order = (req.order ?? []);
            // Reddit wants two at least. What it makes of an order that leaves some out wasn't asked: here those keep
            // their places after the ones that were named.
            if (order.length < 2)
                throw bad("this is too short (min: 2)");
            // The one call about another's that isn't refused as the rest are: Reddit failed at it, naming two widgets that
            // weren't there. Two that are weren't asked.
            try {
                holdHere(req.subreddit, metadata);
            }
            catch {
                throw new Error(`13 INTERNAL: grpc invocation failed with status 13; 500 Internal Server Error (devvit-emu: r/${req.subreddit} isn't the subreddit this request is for, and only that one's widgets can be put in order.)`);
            }
            const wanted = order.map(found);
            const rest = world.widgets.filter((widget) => !wanted.includes(widget));
            world.widgets.splice(0, world.widgets.length, ...wanted, ...rest);
            world.changed();
            return {};
        },
    };
    return { Widgets };
}
