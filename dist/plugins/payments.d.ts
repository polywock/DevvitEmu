import type { Order, OrderStatus, Product, World } from "../world.ts";
import type { Metadata } from "./redis.ts";
/**
 * What an app's server asks about payments: `payments.getProducts`, `getOrders` and `acknowledgeOrderDelivery`.
 * The products are `devvit.json`'s, and the orders are whatever was bought here, in the shell or by a seed.
 *
 * It answers as Reddit did when somebody bought from the probe in a playtest (test/fixtures/on-reddit/payments.json),
 * which isn't always as Devvit's types have it: nothing narrows `getOrders`, a product's accounting type isn't said,
 * and `acknowledgeOrderDelivery` is refused. What's made of an app's answer to `fulfillOrder` is as the bridge
 * between Reddit and an app's server has it (`@devvit/build-pack`).
 *
 * Not asked: a refund, which a playtest has no way to give, and whose orders an app is given where more than one
 * person has bought. One buyer's request and a request that was nobody's were given the same six.
 */
type Service = Record<string, (req: any, metadata?: Metadata) => Promise<unknown>>;
/** A product as Reddit hands it to an app's server: with no accounting type, which only an order's products have. */
export declare const productProto: (product: Product) => {
    sku: string;
    name: string;
    description: string;
    price: {
        amount: number;
        currency: number;
    };
    accountingType: number;
    environment: number;
    productMetadata: {
        [x: string]: string;
    };
    images: {
        icon?: string | undefined;
    };
};
/** An order as an app's `fulfillOrder` and `refundOrder` are sent it. */
export declare const orderSent: (order: Order) => {
    id: string;
    status: OrderStatus;
    createdAt: string;
    updatedAt: string;
    products: {
        images?: {
            icon: string;
        } | undefined;
        sku: string;
        price: number;
        displayName: string;
        accountingType: string;
        description: string;
        metadata: {
            [x: string]: string;
        };
    }[];
    metadata: Record<string, string>;
};
/**
 * devvit.json with the products of its `productsFile` written into it. Devvit reads that file from wherever it's
 * run, and gives up on the whole of devvit.json when it isn't there, which it isn't for an emulator started from
 * somewhere else.
 */
export declare function withProductsRead<T extends {
    payments?: {
        products?: Product[];
        productsFile?: string;
    };
}>(json: T, root: string): T;
/**
 * A product's picture, which Reddit's sheet shows beside its name: a PNG in the app's assets folder, named by its
 * path from there. An app is handed that path back and nothing more, in `getProducts` and in an order. Devvit's CLI won't upload an app whose picture isn't in that folder, isn't a PNG, isn't square or
 * is under 256 pixels a side. `file` is the picture where there's one to show, and `wrong` what the CLI would say.
 */
export declare function productIcon(root: string, assets: string, product: Product): {
    file?: string;
    wrong?: string;
};
/**
 * What Reddit's bridge makes of an app's answer to `fulfillOrder`: nothing at all is a yes, and so is
 * `success: true`. Anything else is a no, with the reason if one was given.
 */
export declare const fulfilled: (answer: unknown) => {
    delivered: true;
} | {
    delivered: false;
    reason: string | undefined;
};
export declare function createPayments(place: World, products: Product[]): {
    PaymentsService: Service;
};
export {};
