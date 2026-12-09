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

The countdown shows days, hours, and seconds and uses the full configured time for expiry. It uses the configured offset throughout, including when a visitor is in a different timezone. Adjust the offset for daylight saving time at the target date. Newsletter submissions use Shopify’s native customer form and tag contacts `newsletter`. Shopify controls whether an address is immediately subscribed or needs to confirm through double opt-in.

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

The six fixtures and 25 original product illustrations are in [catalog](catalog). An authenticated Shopify CLI can seed the fixtures and verify the resulting product, inventory, publication, collection and image relationships. The script reuses existing fixtures by handle, rejects unrelated products with conflicting handles, and leaves the other members of an existing Best sellers collection in place. Run it only on a development store.

```sh
shopify store auth --store your-store.myshopify.com --scopes read_products,write_products,read_files,write_files,read_locations,write_inventory,read_publications,write_publications
node catalog/seed.mjs your-store.myshopify.com
node catalog/seed.mjs your-store.myshopify.com --verify
```

## Reference and assets

The supplied desktop screenshots guided the layout, typography, palette and component geometry. The theme uses original generated editorial photos and original illustrations for the pattern, countdown and catalog. The title uses live text until the original artwork is available. Image generation prompts specified a retro poolside fashion portrait in teal and peach for the hero, a tightly cropped vintage coupe with red taillights for the teaser, and a close-up of coral fabric and teal pool water for the heading. The reference screenshots are excluded from the repository. The bundled typefaces are distributed under their respective [SIL Open Font Licenses](licenses), and Dawn’s [license](LICENSE.md) applies to upstream theme code.

The mobile layout is an adaptation of the desktop references. With layer exports and mobile and hidden-state references, the next pass would replace the stand-in imagery and title artwork, refine type and spacing, and compare the final 375 px and sale or unavailable states with the design. Set the Reviews tab to the merchant’s actual review destination in the theme editor.

## Verification

- Shopify CLI 4.8 Theme Check and strict theme upload completed with no errors. Theme Check reports nine warnings in upstream Dawn code.
- Opened the password-protected Shopify draft at 1440 px and 375 px. Checked the 810 px hero, 567 px teaser, 264 px heading area, and 214 × 415 px desktop card with a 214 × 320 px image. The product grid displayed four and two columns with no horizontal overflow.
- Verified keyboard focus on Reviews and keyboard selection on swatches. Checked the accessible overflow link, fabric subtitle, compare-at pricing, sale tags, unavailable variant, and swatch changes to the image, alt text, price and variant URL. The overflow destination rendered the Dawn product page through the CLI preview.
- Checked the selected variant in the live AJAX cart, the header count, the drawer, duplicate-click prevention, and an unavailable-variant response from Shopify. The preview stayed on the homepage during add-to-cart.
- Verified all 25 variant-to-image relationships in the Shopify Admin API and confirmed that the six products are active, in the Best sellers collection, and published to the Online Store.
- Verified that the live countdown advanced without live announcements. A future date in the browser clock triggered the expiry message and hid the timer in the Shopify CLI preview.
- Verified that the newsletter rejected an invalid address before submission. Shopify's protected form did not complete the test signup, and an Admin API lookup found no record for the test address. Signup confirmation, server-side form feedback, and stored consent remain unverified.
