/*
- struct, union, enum declarations
- function definitions and declarations
- typedef declarations
*/
export default `
;; Structs (Classes)
(struct_specifier
  name: (type_identifier) @name.definition.class
  body: (_)) @definition.class

;; Unions (Classes)
(declaration
  type: (union_specifier
    name: (type_identifier) @name.definition.class)) @definition.class

;; Enums (Classes)
(enum_specifier
  name: (type_identifier) @name.definition.class) @definition.class

;; Struct method declarations (prototype or inline body)
(field_declaration_list
  [
    (field_declaration
      declarator: (function_declarator
        declarator: (field_identifier) @name.definition.method)) @definition.method
    (function_definition
      declarator: (function_declarator
        declarator: (field_identifier) @name.definition.method)) @definition.method
  ])

;; Functions
(function_definition
  declarator: [
    (function_declarator
      declarator: (identifier) @name.definition.function)
    (pointer_declarator
      declarator: (function_declarator
        declarator: (identifier) @name.definition.function))
  ]
) @definition.function

;; Function Prototypes
(declaration
  declarator: [
    (function_declarator
      declarator: (identifier) @name.definition.function)
    (pointer_declarator
      declarator: (function_declarator
        declarator: (identifier) @name.definition.function))
  ]
) @definition.function

;; Typedefs
(type_definition
  declarator: (type_identifier) @name.definition.type) @definition.type

;; References
(identifier) @name.reference
(type_identifier) @name.reference
`;
