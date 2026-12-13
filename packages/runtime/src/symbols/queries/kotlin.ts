/*
- class, interface, enum, object declarations
- function declarations
- property declarations
- type alias declarations
- package declarations
*/
export default `
;; Package
(package_header
  (identifier) @name.definition.module) @definition.module

;; Classes
(class_declaration
  (type_identifier) @name.definition.class) @definition.class

;; Interfaces
((class_declaration
  "interface"
  (type_identifier) @name.definition.interface)) @definition.interface

;; Enums
((class_declaration
  "enum"
  (type_identifier) @name.definition.enum)) @definition.enum

;; Objects
(object_declaration
  (type_identifier) @name.definition.class) @definition.class

;; Functions
(function_declaration
  (simple_identifier) @name.definition.function) @definition.function

;; Methods (functions inside classes/objects)
(class_body
  (function_declaration
    (simple_identifier) @name.definition.method) @definition.method)

;; Properties
(property_declaration
  (simple_identifier) @name.definition.property) @definition.property

;; Type Aliases
(type_alias
  (type_identifier) @name.definition.type) @definition.type

;; References
(simple_identifier) @name.reference
(type_identifier) @name.reference
`;
