/*
- class, interface, enum, record declarations
- annotation type declarations
- method definitions
- package declarations
*/
export default `
;; Package
(package_declaration
  (scoped_identifier) @name.definition.module) @definition.module

;; Classes
(class_declaration
  name: (identifier) @name.definition.class) @definition.class

;; Interfaces
(interface_declaration
  name: (identifier) @name.definition.interface) @definition.interface

;; Enums
(enum_declaration
  name: (identifier) @name.definition.enum) @definition.enum

;; Records (Classes)
(record_declaration
  name: (identifier) @name.definition.class) @definition.class

;; Annotation Types (Interfaces)
(annotation_type_declaration
  name: (identifier) @name.definition.interface) @definition.interface

;; Methods
(method_declaration
  name: (identifier) @name.definition.method) @definition.method

;; References
(identifier) @name.reference
(type_identifier) @name.reference
`;
