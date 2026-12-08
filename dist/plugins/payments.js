import fs from "node:fs";
import path from "node:path";
const STATUS = { NEW: 1, CREATED: 2, PAID: 3, DELIVERED: 4, CANCELED: 5, REVERTED: 6 };
/** Nothing here is paid for, which is what Reddit calls its sandbox. A playtest's products say so, and its orders don't. */
const SANDBOX = 1;
const GOLD = 200;
const header = (metadata, name) => metadata?.[name]?.values[0];
/** By name, which is the order Reddit handed an order's metadata back in, whatever order it was given in. */
const byName = (held) => Object.fromEntries(Object.entries(held ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
const holds = (held, wanted) => Object.entries(wanted ?? {}).every(([key, value]) => held?.[key] === value);
/** A product as Reddit hands it to an app's server: with no accounting type, which only an order's products have. */
export const productProto = (product) => ({
    sku: product.sku,
    name: product.displayName,
    description: product.description ?? "",
    price: { amount: product.price, currency: GOLD },
    accountingType: 0,
    environment: SANDBOX,
    productMetadata: { ...product.metadata },
    images: { ...product.images },
});
/** An order as an app's `fulfillOrder` and `refundOrder` are sent it. */
export const orderSent = (order) => ({
    id: order.id,
    status: order.status,
    createdAt: new Date(order.createdAt).toISOString(),
    updatedAt: new Date(order.updatedAt).toISOString(),
    products: order.products.map((product) => ({
        sku: product.sku,
        price: product.price,
        displayName: product.displayName,
        accountingType: product.accountingType,
        description: product.description ?? "",
        metadata: { ...product.metadata },
        ...(product.images?.icon ? { images: { icon: product.images.icon } } : {}),
    })),
    metadata: byName(order.metadata),
});
/**
 * devvit.json with the products of its `productsFile` written into it. Devvit reads that file from wherever it's
 * run, and gives up on the whole of devvit.json when it isn't there, which it isn't for an emulator started from
 * somewhere else.
 */
export function withProductsRead(json, root) {
    const file = json?.payments?.productsFile;
    if (!file)
        return json;
    const { productsFile: _file, ...payments } = json.payments;
    const read = JSON.parse(fs.readFileSync(path.resolve(root, file), "utf8"));
    return { ...json, payments: { ...payments, products: [...(payments.products ?? []), ...(read.products ?? [])] } };
}
/**
 * A product's picture, which Reddit's sheet shows beside its name: a PNG in the app's assets folder, named by its
 * path from there. An app is handed that path back and nothing more, in `getProducts` and in an order. Devvit's CLI won't upload an app whose picture isn't in that folder, isn't a PNG, isn't square or
 * is under 256 pixels a side. `file` is the picture where there's one to show, and `wrong` what the CLI would say.
 */
export function productIcon(root, assets, product) {
    const named = product.images?.icon;
    if (!named)
        return {};
    const folder = path.resolve(root, assets);
    const file = path.join(folder, named);
    const at = `Product ${product.sku}'s icon, "${named}",`;
    if (!file.startsWith(folder + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile())
        return { wrong: `${at} isn't in the app's assets folder, ${path.relative(root, folder) || "."}/. Devvit won't upload the app: an icon is named by its path from that folder, like "icons/gems.png".` };
    // A picture that's there is shown, whatever else is wrong with it.
    if (named.startsWith("/"))
        return { file, wrong: `${at} begins with a slash, and Devvit looks for it among the app's assets by exactly that name and won't find it. Name it "${named.replace(/^\/+/, "")}".` };
    const head = fs.readFileSync(file).subarray(0, 24);
    if (head.length < 24 || head.readUInt32BE(0) !== 0x89504e47 || head.readUInt32BE(4) !== 0x0d0a1a0a)
        return { file, wrong: `${at} isn't a PNG, which Devvit won't upload: "Product icon must be a PNG".` };
    const [width, height] = [head.readUInt32BE(16), head.readUInt32BE(20)];
    if (width !== height)
        return { file, wrong: `${at} is ${width}x${height}px, and Devvit won't upload one that isn't square.` };
    if (width < 256)
        return { file, wrong: `${at} is ${width}x${height}px, and Devvit won't upload one under 256x256.` };
    return { file };
}
/**
 * What Reddit's bridge makes of an app's answer to `fulfillOrder`: nothing at all is a yes, and so is
 * `success: true`. Anything else is a no, with the reason if one was given.
 */
export const fulfilled = (answer) => !answer || answer.success ? { delivered: true } : { delivered: false, reason: answer.reason };
export function createPayments(place, products) {
    const orderProto = (order) => ({
        id: order.id,
        status: STATUS[order.status],
        createdAt: new Date(order.createdAt).toISOString(),
        updatedAt: new Date(order.updatedAt).toISOString(),
        products: order.products.map(productProto),
        environment: 0,
        metadata: byName(order.metadata),
    });
    // Where a page of orders begins and ends: Reddit's are its own to read, and so are these.
    const cursorOf = (order) => (order ? Buffer.from(order.id).toString("base64url") : "");
    let warned = false;
    const PaymentsService = {
        async GetProducts(req) {
            const skus = (req.skus ?? []);
            return { products: products.filter((product) => (!skus.length || skus.includes(product.sku)) && holds(product.metadata, req.metadata)).map(productProto) };
        },
        // The orders of whoever the request is for. A request that's nobody's, a trigger's or a task's, has everyone's.
        // Asked for one product's, one buyer's or the delivered ones, Reddit gave back every order all the same, and
        // Devvit's own types say of each filter that it does nothing yet. Only `limit` and `cursor` are heeded.
        async GetOrders(req, metadata) {
            const unheeded = ["sku", "buyer", "status", "start", "end"].filter((name) => req[name]).concat(Object.keys(req.metadata ?? {}).length ? ["metadata"] : []);
            if (unheeded.length && !warned) {
                warned = true;
                place.record("error", `payments.getOrders was asked to narrow by ${unheeded.join(", ")}, which Reddit doesn't do`, "Reddit answers with every order whatever it's asked to narrow by: only limit and cursor are heeded. Pick out the orders you want from what comes back.");
            }
            const buyer = header(metadata, "devvit-user");
            // The newest first. They're kept in the order they were made, and two can be made in one moment.
            const found = place.orders.filter((order) => !buyer || order.buyerId === buyer).reverse();
            const from = req.cursor ? found.findIndex((order) => cursorOf(order) === req.cursor) + 1 : 0;
            const limit = Math.max(1, Number(req.limit) || 100);
            const page = found.slice(from, from + limit);
            return { orders: page.map(orderProto), pageInfo: { hasNextPage: from + limit < found.length, endCursor: cursorOf(page.at(-1)), hasPreviousPage: from > 0, startCursor: cursorOf(page[0]) } };
        },
        // Reddit refuses this, in these words, for an order there is and for one there isn't.
        async AcknowledgeOrderDelivery() {
            place.record("error", "The app called payments.acknowledgeOrderDelivery, which Reddit refuses", "An order is delivered when the app's fulfillOrder answers { success: true }, or nothing. There's nothing to say afterwards.");
            throw new Error("12 UNIMPLEMENTED: grpc invocation failed with status 12; method AcknowledgeOrderDelivery not implemented");
        },
    };
    return { PaymentsService };
}
