# Open questions about the file format

Moved from `docs/format.qmd`, which readers see.

- Combine definitions and schemas into one, follow BPMN XML naming for extra schemas
- Use BPMN bpmndi:BPMNDiagram for the layout, e.g., diagram instead of layout; also use the term diagram for the view that shows the drawing
- Use duration, progress, and onset for all elements including events and task as a super class that both can extend, replace timeCycle, timeDate, etc in events
- Simplify the nodes, as it may be better to call it flowNode or just elements like the root study
- Use incoming and outgoing terms
