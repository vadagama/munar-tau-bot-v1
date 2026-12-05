import { Controls, Description, Primary, Stories, Subtitle, Title } from "@storybook/addon-docs/blocks";

export function DocsPage() {
  return <>
    <Title />
    <Subtitle />
    <Description />
    <Primary />
    <div className="ui-docs-controls" role="region" aria-label="Свойства компонента" tabIndex={0}>
      <Controls />
    </div>
    <Stories title="Примеры" />
  </>;
}
