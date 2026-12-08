/**
 * Text as Reddit hands it back beside itself, in HTML, inside the wrapper Reddit's own pages style: Markdown read
 * as Reddit reads it. A paragraph and bold in one were recorded from Reddit. The rest of Markdown is written as
 * Reddit's renderer is known to write it, and wasn't recorded.
 */
export declare function rendered(text: string, wiki?: boolean): string;
