# Spring Break | Shopify Dawn theme assignment

Test 1 is a Spring Break homepage built from three Shopify sections. Test 2 is the reusable `product-miniature` Liquid snippet. The theme is based on Shopify Dawn v15.4.1 and uses Liquid, CSS and vanilla JavaScript. It keeps Dawn’s header, cart components and product template.

The assignment is the published theme on the [development storefront](https://dawn-theme-k1qiinej.myshopify.com/). Open the store directly and enter its storefront password.

## Run locally

Install Node.js 22+ and Shopify CLI 4.8+, then sign in with theme access to a development store.

```sh
npm install -g @shopify/cli@4.8.0
shopify theme check
shopify theme dev --store your-store.myshopify.com
```

For a password-protected store, enter the storefront password when the CLI prompts. The preview is normally served at `http://127.0.0.1:9292`. To deploy another draft theme, use the following command.

```sh
shopify theme push --store your-store.myshopify.com --unpublished --theme "Spring Break" --strict
```

## Theme editor

| Home section | Settings |
| --- | --- |
| Spring Break hero | Background photo, title artwork, artwork alternative text or fallback heading, collection link and label, reviews link and label, and text and button colors |
| Spring drop teaser | Countdown heading, background and artwork, date `YYYY-MM-DD`, 24-hour time `HH:MM`, UTC offset `±HH:MM` at the target date, expiry message, sneak-peek photo and caption, newsletter text, and panel and button colors |
| Spring best sellers | Heading text and photo, collection, product limit, section background, and product text colors |

By default, the fixed **Reviews** tab opens the store’s [Reviews page](https://dawn-theme-k1qiinej.myshopify.com/pages/reviews). It uses Dawn’s contact template with product and review fields. Feedback goes to the store privately. To recreate this on another store, publish a page with handle `reviews` and the `contact` template, or choose a review service URL in the hero. The contact page is the fallback when available.

The sample countdown ends on March 7, 2027 at 10:00 UTC−06:00. It shows days, hours and seconds and uses the full configured time for expiry. The offset is fixed, so check daylight saving time when changing the launch date. Newsletter submissions use Shopify’s native customer form and tag contacts `newsletter`. Shopify controls whether an address is immediately subscribed or needs to confirm through double opt-in.

Render the card with a product, section ID and unique card index. It uses the product’s `Color` option and prefers Shopify’s native swatch when configured. With additional options such as Size, each color uses the corresponding selected-option variant when available, then an available variant in that color. The `+` link opens the full product page. The card works with Dawn’s drawer, notification and page cart settings. This theme defaults to Drawer under **Theme settings → Cart**.

```liquid
{% render 'product-miniature', product: product, section_id: section.id, card_index: forloop.index %}
```

## Sample catalog

| Product | Color variants | Test states |
| --- | ---: | --- |
| Tide One Piece | 3 | Regular pricing |
| Sol Bikini | 4 | Compare-at pricing, with Sky at regular price |
| Dune Shirt | 5 | Four swatches and the link to one more color |
| Jetty Shorts | 6 | Clearance, compare-at pricing, two more colors and sold-out Lagoon |
| Cove Wrap | 3 | Final Sale and compare-at pricing |
| Harbor Tote | 4 | Regular pricing and four swatches |

Use the merchant-owned single-line product metafield `custom.fabric` for the muted subtitle. Apply the exact product tags `Final Sale` and `Clearance` to display the corresponding badges. The card shows compare-at pricing only when the selected variant’s compare-at price exceeds its price.

The six fixtures and 25 color-specific product photos are in [catalog](catalog). An authenticated Shopify CLI can seed the fixtures and verify the resulting product, inventory, publication, collection and image relationships. The script reuses existing fixtures by handle, rejects unrelated products with conflicting handles, and leaves the other members of an existing Best sellers collection in place. Run it only on a development store.

```sh
shopify store auth --store your-store.myshopify.com --scopes read_products,write_products,read_files,write_files,read_locations,write_inventory,read_publications,write_publications
node catalog/seed.mjs your-store.myshopify.com
node catalog/seed.mjs your-store.myshopify.com --verify
```

To refresh photos on an existing set of seeded products, run `node catalog/seed.mjs your-store.myshopify.com --refresh-images`. This mode requires the `spring-break-sample` tag and checks the expected options and media names. It attaches the new images, verifies the variant assignments, then removes the old product associations. The original files remain in Shopify Files.

## Reference and assets

The original Figma layers were unavailable. The supplied hero, teaser, overview and card screenshots guided desktop dimensions, typography and color. The poolside and coupe photographs and all 25 catalog images are generated approximations. See the [image prompts and references](catalog/ART-DIRECTION.md). The handwritten pattern, heart lock and bag icon are SVGs. The Spring Break wordmark uses styled text with an oval year detail by default. Set **Title artwork** to replace it. Best sellers stays editable text filled with a photo using CSS `background-clip: text`.

The bundled typefaces are Instrument Serif, Pinyon Script and La Belle Aurore. Their [SIL Open Font Licenses](licenses) accompany the repository. Dawn’s [license](LICENSE.md) applies to upstream theme code.

### With more time

Compare the typography, photos and sale states against the original layers and replace the approximations with licensed campaign assets. Check the responsive adaptation against a supplied mobile frame and test on physical iOS and Android devices. A merchant with a review platform can set the tab to its public listing.

## Verification

- Shopify CLI 4.8 Theme Check reported zero errors and zero warnings. A strict theme upload succeeded and Shopify’s validator passed all 17 submitted source files. After publication, 26 files matched the local release byte for byte. The homepage template matched after removing Shopify’s generated comment.
- Checked the Shopify storefront and CLI preview at 1440 px and 375 px. The 1440 px layout measured 810 px for the hero, 567 px for the teaser and 264 px for the heading area. Desktop cards measured 214 × 415 px with a 214 × 320 px image. The grid displayed four and two columns respectively with no horizontal overflow.
- Opened the collection and Reviews links and confirmed that the product feedback form rendered. Tested changes to the hero, countdown and product limit in the theme editor and restored the original settings.
- Verified keyboard focus on Reviews and keyboard selection on swatches. Checked the accessible overflow link, fabric subtitle, compare-at pricing, sale tags, unavailable variant, and swatch changes to the image, alt text, price and variant URL. The overflow destination rendered the Dawn product page through the CLI preview.
- Checked the selected variant in the AJAX cart, the header count, the drawer and duplicate-click prevention without a page reload. Delaying Dawn’s drawer script still produced the correct cart when it loaded. Shopify returned HTTP 422 for sold-out Lagoon, the card displayed the error and the button became available again.
- Verified all 25 variant-to-image relationships in the Shopify Admin API and confirmed that the six products are active, in the Best sellers collection, and published to the Online Store.
- Verified that the live countdown advanced without live announcements. A future date in the browser clock triggered the expiry message and hid the timer in the Shopify CLI preview.
- Verified the inline newsletter error for an invalid address. Shopify challenged a valid submission with hCaptcha. The incomplete submission produced no customer record in the Admin API. To finish this check, complete a test signup and compare the success message with the email marketing status under **Customers** in Shopify.
- The storefront password worked in the draft test and the published theme loaded at the regular store URL. Repeated automated sign-ins encountered HTTP 429 responses. Browser logs included blocked Shopify-hosted Shop Pay and font requests. These checks did not reveal an uncaught exception in the theme code.
